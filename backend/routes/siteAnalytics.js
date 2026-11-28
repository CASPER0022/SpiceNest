// ==========================================
// WEBSITE ANALYTICS (ADMIN ONLY): Google Analytics figures for the dashboard's Website tab
//   GET /api/site-analytics?days=7|28|90
// ==========================================
import express from 'express';
import prisma from '../db.js';
import { verifyToken } from './auth.js';
import { getWebsiteReport } from '../utils/googleAnalytics.js';

const router = express.Router();
const ALLOWED_DAYS = [7, 28, 90];

router.get('/', verifyToken, async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user.id }, select: { role: true } });
  if (!user || user.role !== 'ADMIN') return res.status(403).json({ error: 'Access denied: Admins only' });

  const days = ALLOWED_DAYS.includes(Number(req.query.days)) ? Number(req.query.days) : 28;
  try {
    res.json(await getWebsiteReport(days));
  } catch (error) {
    console.error('Website analytics error:', error.message);
    res.status(502).json({ error: error.message || 'Failed to load Google Analytics data' });
  }
});

export default router;
