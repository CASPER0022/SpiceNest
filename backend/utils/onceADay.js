// ==========================================
// JOBS THAT RUN ONCE A DAY ON THE LIVE SERVER (utils/dailySummary.js, utils/dailyBackup.js)
// Each has a table with one row per day ("day", "takenAt", "sentAt"), so a restart or a second server
// (during a deploy) never does the same day twice. A job that failed is tried again after 10 minutes.
// ==========================================
import prisma from '../db.js';

const CHECK_MS = 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;
export const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

// Today in India as "2026-12-30", or null before that hour (Indian time)
export function todayFrom(hour, now = new Date()) {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return ist.getUTCHours() < hour ? null : ist.toISOString().slice(0, 10);
}

const doneDays = new Map(); // table -> last day done, so the database is not asked again all day long

// Table names are written in the code, never taken from outside
export async function isDone(table, day) {
  const [row] = await prisma.$queryRawUnsafe(`SELECT "sentAt" IS NOT NULL AS "sent" FROM "${table}" WHERE "day" = $1::date`, day);
  return Boolean(row?.sent);
}

// Runs the job for that day unless it was done already. The job returns true when it worked.
// Returns true only when it worked now.
export async function oncePerDay(table, day, job) {
  if (doneDays.get(table) === day) return false;
  const taken = await prisma.$queryRawUnsafe(`
    INSERT INTO "${table}" AS d ("day", "takenAt") VALUES ($1::date, now())
    ON CONFLICT ("day") DO UPDATE SET "takenAt" = now()
      WHERE d."sentAt" IS NULL AND d."takenAt" < now() - interval '10 minutes'
    RETURNING "day"`, day);
  if (taken.length === 0) {
    if (await isDone(table, day)) doneDays.set(table, day);
    return false;
  }
  if (!(await job())) return false;
  await prisma.$executeRawUnsafe(`UPDATE "${table}" SET "sentAt" = now() WHERE "day" = $1::date`, day);
  doneDays.set(table, day);
  return true;
}

// Looks every minute whether the job is due. Only on the live server (Render sets RENDER): a server on
// somebody's computer uses the same database.
export function startDailyJob(label, check) {
  if (!process.env.RENDER) return;
  let busy = false;
  const run = async () => {
    if (busy) return;
    busy = true;
    try {
      await check();
    } catch (err) {
      console.error(`${label} failed:`, err.message);
    } finally {
      busy = false;
    }
  };
  run();
  setInterval(run, CHECK_MS).unref();
}
