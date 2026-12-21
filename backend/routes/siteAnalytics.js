// ==========================================
// WEBSITE ANALYTICS (ADMIN ONLY): Google Analytics figures for the dashboard's Google Analytics tab
//   GET /api/site-analytics?days=1|7|28|90          today, or the last N days including today
//   GET /api/site-analytics?start=YYYY-MM-DD&end=YYYY-MM-DD   a custom range (both days included)
//   GET /api/site-analytics/organic-orders   (same dates) orders that came from organic search
//   GET /api/site-analytics/search?days=7|28|90|180|365&type=web|image|video|news   Search Console tab
//   GET /api/site-analytics/search?start=...&end=...&type=...                        (custom range)
// ==========================================
import express from 'express';
import prisma from '../db.js';
import { verifyToken } from './auth.js';
import { getWebsiteReport, todayIst, daysBetween } from '../utils/googleAnalytics.js';
import { getOrganicOrders } from '../utils/organicOrders.js';
import { getSearchConsoleReport, SEARCH_TYPES } from '../utils/searchConsole.js';

const router = express.Router();
const PRESET_DAYS = [1, 7, 28, 90];
const MAX_RANGE_DAYS = 366;
const GA4_FIRST_DATE = '2015-08-14'; // GA4 cannot report on earlier dates
const SEARCH_PRESET_DAYS = [7, 28, 90, 180, 365];
const SEARCH_MONTHS_KEPT = 16; // Search Console keeps 16 months
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const isRealDate = (value) => ISO_DATE.test(value) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const shiftDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

// Works out the requested range, or returns an error message
function requestedRange(query, { presets = PRESET_DAYS, firstDate = GA4_FIRST_DATE, tooEarly = 'Google Analytics has no data that far back.' } = {}) {
  const today = todayIst();
  if (query.start || query.end) {
    const { start, end } = query;
    if (!isRealDate(start) || !isRealDate(end)) return { error: 'Choose a valid From and To date.' };
    if (start > end) return { error: 'The From date must be on or before the To date.' };
    if (end > today) return { error: 'The To date cannot be in the future.' };
    if (start < firstDate) return { error: tooEarly };
    if (daysBetween(start, end) > MAX_RANGE_DAYS) return { error: 'Choose a range of one year or less.' };
    return { start, end };
  }
  const days = presets.includes(Number(query.days)) ? Number(query.days) : 28;
  return { start: shiftDays(today, -(days - 1)), end: today };
}

const isAdmin = async (req) => {
  const user = await prisma.user.findUnique({ where: { id: req.user.id }, select: { role: true } });
  return user?.role === 'ADMIN';
};

router.get('/', verifyToken, async (req, res) => {
  if (!(await isAdmin(req))) return res.status(403).json({ error: 'Access denied: Admins only' });

  const range = requestedRange(req.query);
  if (range.error) return res.status(400).json({ error: range.error });
  try {
    res.json(await getWebsiteReport(range.start, range.end));
  } catch (error) {
    console.error('Website analytics error:', error.message);
    res.status(502).json({ error: error.message || 'Failed to load Google Analytics data' });
  }
});

router.get('/organic-orders', verifyToken, async (req, res) => {
  try {
    if (!(await isAdmin(req))) return res.status(403).json({ error: 'Access denied: Admins only' });
    const range = requestedRange(req.query);
    if (range.error) return res.status(400).json({ error: range.error });
    res.json(await getOrganicOrders(range.start, range.end));
  } catch (error) {
    console.error('Organic orders error:', error.message);
    res.status(502).json({ error: 'Could not load the orders from organic search' });
  }
});

// Search Console tab (its own tab since 15 December 2026; it was part of the Google Analytics tab)
router.get('/search', verifyToken, async (req, res) => {
  if (!(await isAdmin(req))) return res.status(403).json({ error: 'Access denied: Admins only' });
  const firstDate = shiftDays(todayIst(), -Math.round(SEARCH_MONTHS_KEPT * 30.4));
  const range = requestedRange(req.query, { presets: SEARCH_PRESET_DAYS, firstDate, tooEarly: 'Search Console keeps only the last 16 months.' });
  if (range.error) return res.status(400).json({ error: range.error });
  const type = SEARCH_TYPES.includes(req.query.type) ? req.query.type : 'web';
  res.json(await getSearchConsoleReport(range.start, range.end, daysBetween(range.start, range.end), type));
});

export default router;
