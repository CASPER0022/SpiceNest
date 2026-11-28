// ==========================================
// GOOGLE SEARCH CONSOLE figures for the dashboard's Google Analytics tab: how the site does in
// Google search (clicks, impressions, top searches and pages). Uses the same service account as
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

async function query(creds, site, { startDate, endDate, dimensions = [], rowLimit }) {
  const data = await call(creds, 'POST', `/sites/${encodeURIComponent(site)}/searchAnalytics/query`, {
    startDate, endDate, dimensions, dataState: 'all', // 'all' includes the last day or two, which are still being finalised
    ...(rowLimit ? { rowLimit } : {})
  });
  return (data.rows || []).map((row) => ({
    keys: row.keys || [],
    clicks: row.clicks || 0,
    impressions: row.impressions || 0,
    ctr: row.ctr || 0,
    position: row.position || 0
  }));
}

const EMPTY_TOTALS = { clicks: 0, impressions: 0, ctr: 0, position: 0 };
const CACHE_MS = 15 * 60 * 1000; // Search Console updates a few times a day
const cache = new Map();

// Search figures from `start` to `end`, compared with the same number of days just before.
// Never throws: problems come back as { error } so the rest of the tab still loads.
export async function getSearchReport(start, end, days) {
  const creds = credentials();
  if (!creds) return { configured: false };
  const key = `${start}_${end}`;
  const cached = cache.get(key);
  if (cached && cached.expires > Date.now()) return cached.data;
  try {
    const site = await findSite(creds);
    const previous = { startDate: addDays(start, -days), endDate: addDays(start, -1) };
    const [now, before, queries, pages] = await Promise.all([
      query(creds, site, { startDate: start, endDate: end }),
      query(creds, site, previous),
      query(creds, site, { startDate: start, endDate: end, dimensions: ['query'], rowLimit: 15 }),
      query(creds, site, { startDate: start, endDate: end, dimensions: ['page'], rowLimit: 10 })
    ]);
    const strip = ({ keys, ...rest }) => rest; // eslint-disable-line no-unused-vars
    const data = {
      configured: true,
      site,
      totals: now[0] ? strip(now[0]) : EMPTY_TOTALS,
      previousTotals: before[0] ? strip(before[0]) : EMPTY_TOTALS,
      queries: queries.map((row) => ({ query: row.keys[0], ...strip(row) })),
      // Shown as the path, e.g. "/product/cloves"
      pages: pages.map((row) => ({ page: row.keys[0].replace(/^https?:\/\/[^/]+/i, '') || '/', ...strip(row) }))
    };
    if (cache.size >= 40) cache.delete(cache.keys().next().value);
    cache.set(key, { data, expires: Date.now() + CACHE_MS });
    return data;
  } catch (error) {
    console.error('Search Console error:', error.message);
    return { configured: true, error: error.message };
  }
}
