// ==========================================
// GOOGLE SEARCH CONSOLE figures for the dashboard's Search Console tab: how the site does in
// Google search (clicks, impressions, searches, pages, countries, devices, sitemaps). Uses the same service account as
// Google Analytics (see utils/googleAnalytics.js); it must be added as a user of the Search Console
// property, and the "Google Search Console API" must be enabled in its Google Cloud project.
//
// Optional environment: GSC_SITE_URL, the exact property ("sc-domain:idukkiorigins.com" or
// "https://www.idukkiorigins.com/"). Without it, the property the account can see is found automatically.
// ==========================================
import { credentials, accessToken, addDays } from './googleAnalytics.js';

const API = 'https://www.googleapis.com/webmasters/v3';

async function call(creds, method, path, body) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${await accessToken(creds)}`, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data.error?.message || `HTTP ${response.status}`;
    if (/has not been used|is disabled/i.test(message)) {
      throw new Error('Turn on the "Google Search Console API" in the Google Cloud project of the service account.');
    }
    if (response.status === 403) {
      throw new Error(`Search Console refused access. Add ${creds.clientEmail} as a user of your Search Console property (Settings > Users and permissions).`);
    }
    throw new Error(`Search Console: ${message}`);
  }
  return data;
}

let siteUrl = process.env.GSC_SITE_URL || null;

// The Search Console property for this shop: a domain property wins over a URL-prefix one
async function findSite(creds) {
  if (siteUrl) return siteUrl;
  const { siteEntry = [] } = await call(creds, 'GET', '/sites');
  const usable = siteEntry.filter((s) => s.permissionLevel !== 'siteUnverifiedUser' && /idukkiorigins/i.test(s.siteUrl));
  const pick = usable.find((s) => s.siteUrl.startsWith('sc-domain:'))
    || usable.find((s) => s.siteUrl.startsWith('https://www.'))
    || usable[0];
  if (!pick) {
    throw new Error(`Search Console: no property found. Add ${creds.clientEmail} as a user of your Search Console property (Settings > Users and permissions).`);
  }
  siteUrl = pick.siteUrl;
  return siteUrl;
}

async function query(creds, site, { startDate, endDate, dimensions = [], rowLimit, type }) {
  const data = await call(creds, 'POST', `/sites/${encodeURIComponent(site)}/searchAnalytics/query`, {
    startDate, endDate, dimensions, dataState: 'all', // 'all' includes the last day or two, which are still being finalised
    ...(rowLimit ? { rowLimit } : {}),
    ...(type ? { type } : {}) // web (default), image, video or news
  });
  return (data.rows || []).map((row) => ({
    keys: row.keys || [],
    clicks: row.clicks || 0,
    impressions: row.impressions || 0,
    ctr: row.ctr || 0,
    position: row.position || 0
  }));
}

// Clicked Google searches per day (Pacific time), page and device: [{ date, page, device, query, clicks }].
// From a day early, as an Indian morning is still the day before in Pacific time.
const clicksCache = new Map();
export async function getSearchClicks(start, end) {
  const creds = credentials();
  if (!creds) return [];
  const key = `${start}_${end}`;
  const cached = clicksCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.rows;
  const site = await findSite(creds);
  const rows = (await query(creds, site, { startDate: addDays(start, -1), endDate: end, dimensions: ['date', 'page', 'device', 'query'], rowLimit: 5000 }))
    .filter((row) => row.clicks > 0) // Google lists the most clicked first
    .map(({ keys: [date, page, device, text], clicks }) => ({ date, page: pathOf(page), device: device.toLowerCase(), query: text, clicks }));
  if (clicksCache.size >= 40) clicksCache.delete(clicksCache.keys().next().value);
  clicksCache.set(key, { rows, expires: Date.now() + CACHE_MS });
  return rows;
}

const EMPTY_TOTALS = { clicks: 0, impressions: 0, ctr: 0, position: 0 };
const CACHE_MS = 15 * 60 * 1000; // Search Console updates a few times a day

// ==========================================
// The dashboard's own SEARCH CONSOLE tab: everything Search Console reports for the dates, for one
// kind of Google search (web, image, video or news):
//   totals and the same number of days just before; clicks, impressions, CTR and position per day;
//   searches and pages (up to 1,000 each, with the previous period's figures to show the change);
//   which search led to which page; countries; devices; search appearance (rich results...);
//   and the sitemaps Google has with their status.
// Never throws: problems come back as { error }.
// ==========================================
export const SEARCH_TYPES = ['web', 'image', 'video', 'news'];
const ROWS = 1000;
const fullCache = new Map();
const pathOf = (url) => url.replace(/^https?:\/\/[^/]+/i, '') || '/';

export async function getSearchConsoleReport(start, end, days, type = 'web') {
  const creds = credentials();
  if (!creds) return { configured: false };
  const key = `${type}_${start}_${end}`;
  const cached = fullCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.data;
  try {
    const site = await findSite(creds);
    const now = { startDate: start, endDate: end, type };
    const previous = { startDate: addDays(start, -days), endDate: addDays(start, -1), type };
    const [
      totals, previousTotals, daily, queries, previousQueries, pages, previousPages,
      queryPages, countries, devices, appearance, sitemaps
    ] = await Promise.all([
      query(creds, site, now),
      query(creds, site, previous),
      query(creds, site, { ...now, dimensions: ['date'], rowLimit: 500 }),
      query(creds, site, { ...now, dimensions: ['query'], rowLimit: ROWS }),
      query(creds, site, { ...previous, dimensions: ['query'], rowLimit: ROWS }),
      query(creds, site, { ...now, dimensions: ['page'], rowLimit: ROWS }),
      query(creds, site, { ...previous, dimensions: ['page'], rowLimit: ROWS }),
      query(creds, site, { ...now, dimensions: ['query', 'page'], rowLimit: ROWS }),
      query(creds, site, { ...now, dimensions: ['country'], rowLimit: 250 }),
      query(creds, site, { ...now, dimensions: ['device'] }),
      // Search appearance can't be combined with other dimensions; some search types don't have it
      query(creds, site, { ...now, dimensions: ['searchAppearance'] }).catch(() => []),
      call(creds, 'GET', `/sites/${encodeURIComponent(site)}/sitemaps`).catch(() => ({}))
    ]);
    const strip = ({ keys, ...rest }) => rest; // eslint-disable-line no-unused-vars
    const byClicks = (a, b) => b.clicks - a.clicks || b.impressions - a.impressions;
    // Each row with the previous period's clicks, impressions and position for the same search / page
    const withPrevious = (rows, before, label) => {
      const earlier = new Map(before.map((row) => [label(row.keys[0]), row]));
      return rows.map((row) => {
        const name = label(row.keys[0]);
        const old = earlier.get(name);
        return { name, ...strip(row), previous: old ? { clicks: old.clicks, impressions: old.impressions, position: old.position } : null };
      }).sort(byClicks);
    };
    const data = {
      configured: true,
      site,
      type,
      start,
      end,
      previousStart: previous.startDate,
      previousEnd: previous.endDate,
      totals: totals[0] ? strip(totals[0]) : EMPTY_TOTALS,
      previousTotals: previousTotals[0] ? strip(previousTotals[0]) : EMPTY_TOTALS,
      daily: daily.map((row) => ({ date: row.keys[0], ...strip(row) })).sort((a, b) => a.date.localeCompare(b.date)),
      queries: withPrevious(queries, previousQueries, (q) => q),
      pages: withPrevious(pages, previousPages, pathOf),
      queryPages: queryPages.map((row) => ({ query: row.keys[0], page: pathOf(row.keys[1]), ...strip(row) })).sort(byClicks),
      countries: countries.map((row) => ({ country: row.keys[0], ...strip(row) })).sort(byClicks),
      devices: devices.map((row) => ({ device: row.keys[0], ...strip(row) })).sort(byClicks),
      appearance: appearance.map((row) => ({ appearance: row.keys[0], ...strip(row) })).sort(byClicks),
      sitemaps: (sitemaps.sitemap || []).map((map) => ({
        path: map.path,
        lastSubmitted: map.lastSubmitted || null,
        lastDownloaded: map.lastDownloaded || null,
        isPending: Boolean(map.isPending),
        warnings: Number(map.warnings || 0),
        errors: Number(map.errors || 0),
        submitted: (map.contents || []).reduce((sum, c) => sum + Number(c.submitted || 0), 0)
      })),
      generatedAt: new Date().toISOString()
    };
    if (fullCache.size >= 40) fullCache.delete(fullCache.keys().next().value);
    fullCache.set(key, { data, expires: Date.now() + CACHE_MS });
    return data;
  } catch (error) {
    console.error('Search Console error:', error.message);
    return { configured: true, error: error.message };
  }
}
