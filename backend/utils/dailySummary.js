// ==========================================
// DAILY ORDER SUMMARY (email to the shop)
// Every morning at 6:00 (Indian time): yesterday's orders, what to pack, and one PDF with the
// packing slips of all of them (a summary page first), to pass on to the packing staff.
// If the server is not running at 6:00, the email goes out as soon as it is.
// ==========================================
import prisma from '../db.js';
import { sendDailySummary } from './emailService.js';
import { renderPackingSlipsPdf, packingSlipsFileName } from './packingSlip.js';
import { NON_TAXABLE_STATUSES } from './tax.js';
import { PACK_KG } from './pricing.js';
import { backupProblem } from './dailyBackup.js';
import { DAY_MS, IST_OFFSET_MS, todayFrom, oncePerDay, startDailyJob } from './onceADay.js';

const SEND_HOUR = 6;

// The day whose orders are due to be sent now, as "2026-12-29", or null before 6:00
export function dueDay(now = new Date()) {
  const today = todayFrom(SEND_HOUR, now);
  return today && new Date(Date.parse(today) - DAY_MS).toISOString().slice(0, 10);
}

// Orders placed on that day in Indian time, oldest first. Not the cancelled, refunded and unpaid ones:
// there is nothing to pack.
async function ordersOf(day) {
  const start = new Date(Date.parse(day) - IST_OFFSET_MS);
  return prisma.order.findMany({
    where: { createdAt: { gte: start, lt: new Date(start.getTime() + DAY_MS) }, status: { notIn: NON_TAXABLE_STATUSES } },
    include: { items: { include: { product: true } } },
    orderBy: { createdAt: 'asc' }
  });
}

// Every pack of these orders added up, so they can be made ready in one go: [{ name, weight, quantity }]
export function packTotals(orders) {
  const packs = new Map();
  for (const item of orders.flatMap((order) => order.items || [])) {
    const name = item.productName || item.product?.name || 'Product';
    const key = `${name}|${item.weight}`;
    packs.set(key, { name, weight: item.weight, quantity: (packs.get(key)?.quantity || 0) + item.quantity });
  }
  const kg = (pack) => PACK_KG[String(pack.weight || '').toLowerCase()] || 0;
  return [...packs.values()].sort((a, b) => a.name.localeCompare(b.name) || kg(a) - kg(b));
}

// Sends yesterday's summary if it is time and it has not been sent. Returns the day it sent, or null.
export async function sendSummaryIfDue(now = new Date()) {
  const day = dueDay(now);
  if (!day) return null;
  const sent = await oncePerDay('DailySummary', day, async () => {
    const orders = await ordersOf(day);
    const packs = packTotals(orders);
    let slips = null;
    if (orders.length > 0) {
      try {
        slips = { name: packingSlipsFileName(day), content: await renderPackingSlipsPdf(orders, { day, packs }) };
      } catch (err) {
        console.error(`Packing slips of ${day} could not be created:`, err);
      }
    }
    // The shop should hear about a missing backup, but it never holds up the orders
    const noBackup = await backupProblem(now).catch((err) => {
      console.error('The daily backup could not be checked:', err.message);
      return 'It could not be checked.';
    });
    return sendDailySummary({ day, orders, packs, slips, noBackup });
  });
  if (!sent) return null;
  console.log(`📧 Order summary of ${day} sent`);
  return day;
}

export function startDailySummary() {
  startDailyJob('Daily order summary', () => sendSummaryIfDue());
}
