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

const SEND_HOUR = 6;
const CHECK_MS = 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

// The day whose orders are due to be sent now, as "2026-12-29", or null before 6:00
export function dueDay(now = new Date()) {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  if (ist.getUTCHours() < SEND_HOUR) return null;
  return new Date(ist.getTime() - DAY_MS).toISOString().slice(0, 10);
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

// Takes the day for this server, so two servers running at once (during a deploy) never both send it.
// A day that was taken but not sent can be taken again after 10 minutes. False when there is nothing to do.
async function takeDay(day) {
  const rows = await prisma.$queryRaw`
    INSERT INTO "DailySummary" ("day", "takenAt") VALUES (${day}::date, now())
    ON CONFLICT ("day") DO UPDATE SET "takenAt" = now()
      WHERE "DailySummary"."sentAt" IS NULL AND "DailySummary"."takenAt" < now() - interval '10 minutes'
    RETURNING "day"`;
  return rows.length > 0;
}

let sentDay = null; // so the database is not asked again all day long

// Sends yesterday's summary if it is time and it has not been sent. Returns the day it sent, or null.
export async function sendSummaryIfDue(now = new Date()) {
  const day = dueDay(now);
  if (!day || day === sentDay) return null;
  if (!(await takeDay(day))) {
    const [row] = await prisma.$queryRaw`SELECT "sentAt" IS NOT NULL AS "sent" FROM "DailySummary" WHERE "day" = ${day}::date`;
    if (row?.sent) sentDay = day;
    return null;
  }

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
  if (!(await sendDailySummary({ day, orders, packs, slips }))) return null;
  await prisma.$executeRaw`UPDATE "DailySummary" SET "sentAt" = now() WHERE "day" = ${day}::date`;
  sentDay = day;
  console.log(`📧 Order summary of ${day} sent: ${orders.length} order(s)`);
  return day;
}

// Only on the live server (Render sets RENDER): a server on somebody's computer uses the same database
export function startDailySummary() {
  if (!process.env.RENDER) return;
  let busy = false;
  const check = async () => {
    if (busy) return;
    busy = true;
    try {
      await sendSummaryIfDue();
    } catch (err) {
      console.error('Daily order summary failed:', err.message);
    } finally {
      busy = false;
    }
  };
  check();
  setInterval(check, CHECK_MS).unref();
}
