// ==========================================
// ORDERS FROM ORGANIC SEARCH, for the dashboard's Google Analytics tab: what each buyer who came from
// a search engine bought, the page they landed on, and the searches that probably brought them.
//
// Google never says what one buyer searched for. Google Analytics gives the order number and landing
// page; Search Console gives the searches clicked per page, day and device. Joining the two gives:
//   match 'day'    - searches clicked for that page, on the day of the order, on the same kind of device
//   match 'period' - otherwise, the most clicked searches for that page in the chosen dates
// ==========================================
import prisma from '../db.js';
import { getOrganicPurchases } from './googleAnalytics.js';
import { getSearchClicks } from './searchConsole.js';

const MAX_SEARCHES = 5;
const NOT_SET = new Set(['', '(not set)']);

// "/product/cardamom/?x=1" -> "/product/cardamom"
export const cleanPath = (path) => String(path || '').split(/[?#]/)[0].replace(/(.)\/+$/, '$1');

// Search Console's days are in Pacific time
export const pacificDate = (date) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(date);

// The searches behind one order, most clicked first: { match, searches: [{ query, clicks }] }
export function likelySearches({ page, device, at }, clicks) {
  const forPage = clicks.filter((row) => cleanPath(row.page) === page);
  const top = (rows) => {
    const byQuery = new Map();
    for (const row of rows) byQuery.set(row.query, (byQuery.get(row.query) || 0) + row.clicks);
    return [...byQuery].map(([query, count]) => ({ query, clicks: count }))
      .sort((a, b) => b.clicks - a.clicks || a.query.localeCompare(b.query)).slice(0, MAX_SEARCHES);
  };
  const day = at ? pacificDate(at) : null;
  const sameDay = top(forPage.filter((row) => row.date === day && row.device === device));
  if (sameDay.length) return { match: 'day', searches: sameDay };
  const inPeriod = top(forPage);
  return { match: inPeriod.length ? 'period' : null, searches: inPeriod };
}

// { configured, orders: [...newest first], searchError }
export async function getOrganicOrders(start, end) {
  const purchases = await getOrganicPurchases(start, end);
  if (!purchases) return { configured: false, orders: [] };

  // One row per order: GA can list an order twice, once without its landing page
  const byOrder = new Map();
  for (const row of purchases) {
    const id = Number(row.transactionId);
    if (!Number.isInteger(id) || id <= 0) continue;
    const page = NOT_SET.has(row.landingPage) ? '' : cleanPath(row.landingPage);
    if (!byOrder.has(id) || (page && !byOrder.get(id).page)) {
      byOrder.set(id, { id, page, source: row.sessionSource, device: row.deviceCategory });
    }
  }
  if (byOrder.size === 0) return { configured: true, orders: [], searchError: null };

  const [found, search] = await Promise.all([
    prisma.order.findMany({
      where: { id: { in: [...byOrder.keys()] } },
      select: { id: true, status: true, totalAmount: true, createdAt: true, items: { select: { productName: true, weight: true, quantity: true } } }
    }),
    getSearchClicks(start, end).then((clicks) => ({ clicks, error: null })).catch((error) => {
      console.error('Searches behind orders:', error.message);
      return { clicks: [], error: error.message };
    })
  ]);
  const saved = new Map(found.map((order) => [order.id, order]));

  const orders = [...byOrder.values()].map((row) => {
    const order = saved.get(row.id);
    // Search Console covers Google only
    const likely = row.page && /google/i.test(row.source)
      ? likelySearches({ page: row.page, device: row.device, at: order?.createdAt }, search.clicks)
      : { match: null, searches: [] };
    return {
      ...row,
      deleted: !order, // deleted in the dashboard since
      status: order?.status || null,
      total: order?.totalAmount ?? null,
      createdAt: order?.createdAt || null,
      items: (order?.items || []).map((item) => `${item.productName || 'Product'} ${item.weight}${item.quantity > 1 ? ` × ${item.quantity}` : ''}`),
      ...likely
    };
  }).sort((a, b) => b.id - a.id);
  return { configured: true, orders, searchError: search.error };
}
