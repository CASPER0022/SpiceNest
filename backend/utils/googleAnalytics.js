// ==========================================
// GOOGLE ANALYTICS (GA4) reports for the admin dashboard, through the Google Analytics Data API.
// Signs in as a Google Cloud service account that has Viewer access to the GA4 property.
//
// Environment (Render):
//   GA_PROPERTY_ID          the numeric GA4 property ID (Admin > Property details), e.g. 412345678
//   GA_SERVICE_ACCOUNT_JSON the service account's key file, pasted whole (the JSON text)
//   or instead of the JSON:  GA_CLIENT_EMAIL + GA_PRIVATE_KEY
// ==========================================
import jwt from 'jsonwebtoken';

// Read-only access to Google Analytics and Search Console (the same service account is used for both)
const SCOPE = 'https://www.googleapis.com/auth/analytics.readonly https://www.googleapis.com/auth/webmasters.readonly';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://analyticsdata.googleapis.com/v1beta';
const REPORT_CACHE_MS = 15 * 60 * 1000; // GA data is only a few minutes fresh anyway; keeps API quota low
const TODAY_CACHE_MS = 5 * 60 * 1000;     // ranges that include today

export function credentials() {
  const propertyId = String(process.env.GA_PROPERTY_ID || '').replace(/^properties\//, '').trim();
  let clientEmail = process.env.GA_CLIENT_EMAIL;
  let privateKey = process.env.GA_PRIVATE_KEY;
  if (process.env.GA_SERVICE_ACCOUNT_JSON) {
    try {
      const key = JSON.parse(process.env.GA_SERVICE_ACCOUNT_JSON);
      clientEmail = key.client_email;
      privateKey = key.private_key;
    } catch {
      console.error('GA_SERVICE_ACCOUNT_JSON is not valid JSON');
    }
  }
  // Keys pasted into a single-line env value keep their line breaks as "\n"
  privateKey = privateKey ? privateKey.replace(/\\n/g, '\n') : privateKey;
  if (!propertyId || !clientEmail || !privateKey) return null;
  return { propertyId, clientEmail, privateKey };
}

export const isGaConfigured = () => credentials() !== null;

let token = null; // { value, expires }
export async function accessToken(creds) {
  if (token && token.expires > Date.now() + 60_000) return token.value;
  const now = Math.floor(Date.now() / 1000);
  const assertion = jwt.sign(
    { iss: creds.clientEmail, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 },
    creds.privateKey,
    { algorithm: 'RS256' }
  );
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion })
  });
  const data = await response.json();
  if (!response.ok) throw new Error(`Google sign-in failed: ${data.error_description || data.error || response.status}`);
  token = { value: data.access_token, expires: Date.now() + data.expires_in * 1000 };
  return token.value;
}

async function call(creds, method, body) {
  const response = await fetch(`${API}/properties/${creds.propertyId}:${method}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken(creds)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok) {
    const message = data.error?.message || `HTTP ${response.status}`;
    if (response.status === 403) {
      throw new Error(`Google Analytics refused access. Add ${creds.clientEmail} as a Viewer in GA4 (Admin > Property access management). ${message}`);
    }
    throw new Error(`Google Analytics: ${message}`);
  }
  return data;
}

// Turns a GA response into plain objects: { <dimension>: string, <metric>: number }
function rowsOf(report, dimensions, metrics) {
  return (report.rows || []).map((row) => {
    const out = {};
    dimensions.forEach((name, i) => { out[name] = row.dimensionValues[i].value; });
    metrics.forEach((name, i) => { out[name] = Number(row.metricValues[i].value) || 0; });
    return out;
  });
}

function runReport(creds, { dimensions = [], metrics, dateRanges, orderBy, limit, filter }) {
  return call(creds, 'runReport', {
    dateRanges,
    dimensions: dimensions.map((name) => ({ name })),
    metrics: metrics.map((name) => ({ name })),
    ...(orderBy ? { orderBys: [{ metric: { metricName: orderBy }, desc: true }] } : {}),
    ...(limit ? { limit } : {}),
    ...(filter ? { dimensionFilter: filter } : {})
  }).then((report) => rowsOf(report, dimensions, metrics));
}

const TOTAL_METRICS = ['activeUsers', 'newUsers', 'sessions', 'screenPageViews', 'engagementRate', 'averageSessionDuration', 'ecommercePurchases', 'purchaseRevenue'];
const FUNNEL_EVENTS = ['view_item', 'add_to_cart', 'begin_checkout', 'purchase'];

const cache = new Map();
const MAX_CACHED_RANGES = 40;

// Dates are 'YYYY-MM-DD' in the shop's time zone (IST), the same as the GA4 property reports in
const DAY_MS = 86400000;
export const todayIst = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
export const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (start, end) => Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / DAY_MS) + 1;

// Everything the dashboard's Google Analytics tab shows, from `start` to `end` (both included).
// It is compared with the period of the same length just before it. A single day is shown per hour.
export async function getWebsiteReport(start, end) {
  const creds = credentials();
  if (!creds) return { configured: false };

  const key = `${start}_${end}`;
  const cached = cache.get(key);
  if (cached && cached.expires > Date.now()) return cached.data;

  const days = daysBetween(start, end);
  const hourly = days === 1;
  const current = { startDate: start, endDate: end };
  const previous = { startDate: addDays(start, -days), endDate: addDays(start, -1) };
  const range = [current];

  const [totalsNow, totalsBefore, timeline, channels, sources, funnel, products, pages, cities, devices, live] = await Promise.all([
    runReport(creds, { metrics: TOTAL_METRICS, dateRanges: [current] }),
    runReport(creds, { metrics: TOTAL_METRICS, dateRanges: [previous] }),
    runReport(creds, { dimensions: [hourly ? 'hour' : 'date'], metrics: ['activeUsers', 'sessions'], dateRanges: range }),
    runReport(creds, { dimensions: ['sessionDefaultChannelGroup'], metrics: ['sessions', 'ecommercePurchases'], dateRanges: range, orderBy: 'sessions', limit: 8 }),
    runReport(creds, { dimensions: ['sessionSource'], metrics: ['sessions', 'ecommercePurchases'], dateRanges: range, orderBy: 'sessions', limit: 10 }),
    runReport(creds, {
      dimensions: ['eventName'], metrics: ['totalUsers', 'eventCount'], dateRanges: range,
      filter: { filter: { fieldName: 'eventName', inListFilter: { values: FUNNEL_EVENTS } } }
    }),
    runReport(creds, { dimensions: ['itemName'], metrics: ['itemsViewed', 'itemsAddedToCart', 'itemsPurchased', 'itemRevenue'], dateRanges: range, orderBy: 'itemsViewed', limit: 15 }),
    runReport(creds, { dimensions: ['pagePath', 'pageTitle'], metrics: ['screenPageViews', 'activeUsers'], dateRanges: range, orderBy: 'screenPageViews', limit: 50 })
      .then(topPages),
    runReport(creds, { dimensions: ['city', 'region'], metrics: ['activeUsers'], dateRanges: range, orderBy: 'activeUsers', limit: 10 }),
    runReport(creds, { dimensions: ['deviceCategory'], metrics: ['activeUsers'], dateRanges: range, orderBy: 'activeUsers' }),
    call(creds, 'runRealtimeReport', { metrics: [{ name: 'activeUsers' }] })
      .then((report) => Number(report.rows?.[0]?.metricValues?.[0]?.value) || 0)
      .catch(() => null)
  ]);

  const emptyTotals = Object.fromEntries(TOTAL_METRICS.map((m) => [m, 0]));
  const funnelByEvent = Object.fromEntries(funnel.map((row) => [row.eventName, row]));

  const data = {
    configured: true,
    start,
    end,
    days,
    previousStart: previous.startDate,
    previousEnd: previous.endDate,
    generatedAt: new Date().toISOString(),
    liveVisitors: live,
    totals: totalsNow[0] || emptyTotals,
    previousTotals: totalsBefore[0] || emptyTotals,
    // One point per hour (single day) or per day; GA leaves out empty ones, so they are filled with 0
    timeline: { unit: hourly ? 'hour' : 'day', points: hourly ? fillHours(timeline, end) : fillDays(timeline, start, days) },
    channels,
    sources,
    funnel: FUNNEL_EVENTS.map((event) => ({ event, users: funnelByEvent[event]?.totalUsers || 0, count: funnelByEvent[event]?.eventCount || 0 })),
    products,
    pages,
    cities,
    devices
  };

  // Ranges that include today keep changing, so they are refreshed sooner
  if (cache.size >= MAX_CACHED_RANGES) cache.delete(cache.keys().next().value);
  cache.set(key, { data, expires: Date.now() + (end === todayIst() ? TODAY_CACHE_MS : REPORT_CACHE_MS) });
  return data;
}

// Purchases of visitors who came from organic search, with their order number (sent as GA's
// transaction ID) and landing page. null when Google Analytics isn't connected.
const purchaseCache = new Map();
export async function getOrganicPurchases(start, end) {
  const creds = credentials();
  if (!creds) return null;
  const key = `${start}_${end}`;
  const cached = purchaseCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.rows;
  const rows = await runReport(creds, {
    dimensions: ['transactionId', 'sessionSource', 'landingPage', 'deviceCategory'],
    metrics: ['ecommercePurchases'],
    dateRanges: [{ startDate: start, endDate: end }],
    orderBy: 'ecommercePurchases',
    limit: 500,
    filter: { filter: { fieldName: 'sessionDefaultChannelGroup', stringFilter: { value: 'Organic Search' } } }
  });
  const purchases = rows.filter((row) => row.ecommercePurchases > 0);
  if (purchaseCache.size >= MAX_CACHED_RANGES) purchaseCache.delete(purchaseCache.keys().next().value);
  purchaseCache.set(key, { rows: purchases, expires: Date.now() + (end === todayIst() ? TODAY_CACHE_MS : REPORT_CACHE_MS) });
  return purchases;
}

// Pages that have no title of their own (GA records just "Idukki Origins") are named by their address
const PAGE_NAMES = {
  '/cart': 'Cart',
  '/checkout': 'Checkout',
  '/dashboard': 'Admin dashboard',
  '/orders': 'My orders',
  '/success': 'Order placed',
  '/track-order': 'Track order',
  '/profile': 'My profile',
  '/wishlist': 'Wishlist',
  '/viewed': 'Recently viewed',
  '/login': 'Login',
  '/signup': 'Sign up',
  '/forgot-password': 'Forgot password',
  '/reset-password': 'Reset password',
  '/verify-email': 'Verify email'
};

function pageName(path, title) {
  if (path === '/') return 'Home';
  const generic = !title || /^Idukki Origins(\s*[|\-—].*)?$/i.test(title);
  if (!generic) return title;
  return PAGE_NAMES[path] || path;
}

// One row per page, named by its title. A page can be recorded under more than one title (e.g. a
// title shown while it was still loading), so rows are merged by address; the most-viewed title wins.
function topPages(rows) {
  const byPath = new Map();
  for (const row of rows) {
    const title = pageName(row.pagePath, String(row.pageTitle || '').replace(/\s*\|\s*Idukki Origins\s*$/i, '').trim());
    const page = byPath.get(row.pagePath);
    if (page) {
      page.screenPageViews += row.screenPageViews;
      page.activeUsers += row.activeUsers;
    } else {
      byPath.set(row.pagePath, { pagePath: row.pagePath, pageTitle: title, screenPageViews: row.screenPageViews, activeUsers: row.activeUsers });
    }
  }
  return [...byPath.values()].sort((a, b) => b.screenPageViews - a.screenPageViews).slice(0, 10);
}

function fillDays(rows, start, days) {
  const byDate = new Map(rows.map((row) => [row.date, row]));
  const out = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(start, i);
    const row = byDate.get(date.replace(/-/g, '')); // GA dates are YYYYMMDD
    out.push({ key: date, activeUsers: row?.activeUsers || 0, sessions: row?.sessions || 0 });
  }
  return out;
}

function fillHours(rows, date) {
  const byHour = new Map(rows.map((row) => [Number(row.hour), row]));
  // For today, stop at the current hour instead of showing empty hours still to come
  const lastHour = date === todayIst() ? new Date(Date.now() + 5.5 * 3600 * 1000).getUTCHours() : 23;
  const out = [];
  for (let hour = 0; hour <= lastHour; hour++) {
    const row = byHour.get(hour);
    out.push({ key: hour, activeUsers: row?.activeUsers || 0, sessions: row?.sessions || 0 });
  }
  return out;
}
