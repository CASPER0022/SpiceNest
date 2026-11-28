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

const SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://analyticsdata.googleapis.com/v1beta';
const REPORT_CACHE_MS = 15 * 60 * 1000; // GA data is only a few minutes fresh anyway; keeps API quota low

function credentials() {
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
async function accessToken(creds) {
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

// Everything the dashboard's Website tab shows, for the last `days` days (today included)
export async function getWebsiteReport(days) {
  const creds = credentials();
  if (!creds) return { configured: false };

  const cached = cache.get(days);
  if (cached && cached.expires > Date.now()) return cached.data;

  const current = { startDate: `${days - 1}daysAgo`, endDate: 'today' };
  const previous = { startDate: `${2 * days - 1}daysAgo`, endDate: `${days}daysAgo` };
  const range = [current];

  const [totalsNow, totalsBefore, daily, channels, sources, funnel, products, pages, cities, devices, live] = await Promise.all([
    runReport(creds, { metrics: TOTAL_METRICS, dateRanges: [current] }),
    runReport(creds, { metrics: TOTAL_METRICS, dateRanges: [previous] }),
    runReport(creds, { dimensions: ['date'], metrics: ['activeUsers', 'sessions'], dateRanges: range }),
    runReport(creds, { dimensions: ['sessionDefaultChannelGroup'], metrics: ['sessions', 'ecommercePurchases'], dateRanges: range, orderBy: 'sessions', limit: 8 }),
    runReport(creds, { dimensions: ['sessionSource'], metrics: ['sessions', 'ecommercePurchases'], dateRanges: range, orderBy: 'sessions', limit: 10 }),
    runReport(creds, {
      dimensions: ['eventName'], metrics: ['totalUsers', 'eventCount'], dateRanges: range,
      filter: { filter: { fieldName: 'eventName', inListFilter: { values: FUNNEL_EVENTS } } }
    }),
    runReport(creds, { dimensions: ['itemName'], metrics: ['itemsViewed', 'itemsAddedToCart', 'itemsPurchased', 'itemRevenue'], dateRanges: range, orderBy: 'itemsViewed', limit: 15 }),
    runReport(creds, { dimensions: ['pagePath'], metrics: ['screenPageViews', 'activeUsers'], dateRanges: range, orderBy: 'screenPageViews', limit: 10 }),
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
    days,
    generatedAt: new Date().toISOString(),
    liveVisitors: live,
    totals: totalsNow[0] || emptyTotals,
    previousTotals: totalsBefore[0] || emptyTotals,
    // GA dates are YYYYMMDD; days with no visits are missing, so fill them in
    daily: fillDays(daily, days),
    channels,
    sources,
    funnel: FUNNEL_EVENTS.map((event) => ({ event, users: funnelByEvent[event]?.totalUsers || 0, count: funnelByEvent[event]?.eventCount || 0 })),
    products,
    pages,
    cities,
    devices
  };
  cache.set(days, { data, expires: Date.now() + REPORT_CACHE_MS });
  return data;
}

function fillDays(rows, days) {
  const byDate = new Map(rows.map((row) => [row.date, row]));
  const out = [];
  // GA reports in the property's time zone; IST for this shop
  const todayIst = new Date(Date.now() + 5.5 * 3600 * 1000);
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(todayIst.getTime() - i * 86400000);
    const key = d.toISOString().slice(0, 10).replace(/-/g, '');
    const row = byDate.get(key);
    out.push({ date: `${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6)}`, activeUsers: row?.activeUsers || 0, sessions: row?.sessions || 0 });
  }
  return out;
}
