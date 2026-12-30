// ==========================================
// DAILY BACKUP (email to the shop)
// Every morning at 5:00 (Indian time) the whole database goes to the shop's mailbox as one locked file.
// Without BACKUP_PASSWORD nothing is sent: customers' details never leave the server unlocked.
// If a day is missed, the 6:00 order summary says so.
// ==========================================
import prisma from '../db.js';
import { sendBackup } from './emailService.js';
import { readShopData, lockBackup, openBackup, usablePassword } from './backup.js';
import { todayFrom, oncePerDay, isDone, startDailyJob } from './onceADay.js';

const TABLE = 'DailyBackup';
const BACKUP_HOUR = 5;

// "2026-12-30" -> "Idukki-Origins-Backup-30-Dec-2026.txt" (Brevo only takes certain file types)
export const backupFileName = (day) =>
  `Idukki-Origins-Backup-${new Date(day).toLocaleDateString('en-GB', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' }).replace(/ /g, '-')}.txt`;

// Sends today's backup if it is time and it has not been sent. Returns the day it sent, or null.
export async function sendBackupIfDue(now = new Date()) {
  const day = todayFrom(BACKUP_HOUR, now);
  const password = usablePassword(process.env.BACKUP_PASSWORD);
  if (!day || !password) return null;
  const sent = await oncePerDay(TABLE, day, async () => {
    const data = await readShopData(prisma);
    const file = await lockBackup(data, password);
    // Opened again before it is sent, so a file that cannot be opened is never taken for a backup
    if (JSON.stringify(await openBackup(file, password)) !== JSON.stringify(data)) throw new Error('The backup file does not match the database');
    return sendBackup({ day, tables: data.tables, file: { name: backupFileName(day), content: Buffer.from(file) } });
  });
  if (!sent) return null;
  console.log(`💾 Backup of ${day} sent`);
  return day;
}

// Why there is no backup of today, for the order summary. Null when it was sent.
export async function backupProblem(now = new Date()) {
  if (!usablePassword(process.env.BACKUP_PASSWORD)) return 'The backup password (BACKUP_PASSWORD) is missing on Render, or shorter than 12 characters.';
  const day = todayFrom(BACKUP_HOUR, now);
  if (!day || (await isDone(TABLE, day))) return null;
  return 'It could not be made or emailed. The server keeps trying every 10 minutes.';
}

export function startDailyBackup() {
  if (process.env.RENDER && !usablePassword(process.env.BACKUP_PASSWORD)) console.error('⚠️ No daily backup: BACKUP_PASSWORD is missing or shorter than 12 characters');
  startDailyJob('Daily backup', () => sendBackupIfDue());
}
