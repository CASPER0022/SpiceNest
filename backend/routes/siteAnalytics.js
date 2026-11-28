// ==========================================
// WEBSITE ANALYTICS (ADMIN ONLY): Google Analytics figures for the dashboard's Google Analytics tab
//   GET /api/site-analytics?days=1|7|28|90          today, or the last N days including today
//   GET /api/site-analytics?start=YYYY-MM-DD&end=YYYY-MM-DD   a custom range (both days included)
// ==========================================
import express from 'express';
import prisma from '../db.js';
import { verifyToken } from './auth.js';
import { getWebsiteReport, todayIst, daysBetween } from '../utils/googleAnalytics.js';
import { getSearchReport } from '../utils/searchConsole.js';

const router = express.Router();
const PRESET_DAYS = [1, 7, 28, 90];
const MAX_RANGE_DAYS = 366;
const GA4_FIRST_DATE = '2015-08-14'; // GA4 cannot report on earlier dates
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const isRealDate = (value) => ISO_DATE.test(value) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const shiftDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

// Works out the requested range, or returns an error message
function requestedRange(query) {
  const today = todayIst();
  if (query.start || query.end) {
    const { start, end } = query;
    if (!isRealDate(start) || !isRealDate(end)) return { error: 'Choose a valid From and To date.' };
    if (start > end) return { error: 'The From date must be on or before the To date.' };
    if (end > today) return { error: 'The To date cannot be in the future.' };
    if (start < GA4_FIRST_DATE) return { error: 'Google Analytics has no data that far back.' };
    if (daysBetween(start, end) > MAX_RANGE_DAYS) return { error: 'Choose a range of one year or less.' };
    return { start, end };
  }
  const days = PRESET_DAYS.includes(Number(query.days)) ? Number(query.days) : 28;
  return { start: shiftDays(today, -(days - 1)), end: today };
}

router.get('/', verifyToken, async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user.id }, select: { role: true } });
  if (!user || user.role !== 'ADMIN') return res.status(403).json({ error: 'Access denied: Admins only' });

  const range = requestedRange(req.query);
  if (range.error) return res.status(400).json({ error: range.error });
  try {
    // Search Console problems come back inside `search`, so they never block the Analytics figures
    const [report, search] = await Promise.all([
      getWebsiteReport(range.start, range.end),
      getSearchReport(range.start, range.end, daysBetween(range.start, range.end))
    ]);
    res.json({ ...report, search });
  } catch (error) {
    console.error('Website analytics error:', error.message);
    res.status(502).json({ error: error.message || 'Failed to load Google Analytics data' });
  }
});

export default router;
