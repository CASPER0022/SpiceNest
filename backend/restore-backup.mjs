// Opens a backup file from the "Backup of ..." email (utils/backup.js).
//   node restore-backup.mjs <file>                   shows what is inside, changes nothing
//   node restore-backup.mjs <file> --save <folder>   also writes every table to a readable file there
//   node restore-backup.mjs <file> --restore         puts everything into the database of backend/.env,
//                                                    only if its tables are there and empty
// Asks for the backup password (or takes BACKUP_PASSWORD).
//
// The whole database is lost:
//   1. Make a new Supabase project and put its two addresses in backend/.env (DATABASE_URL, DIRECT_URL)
//   2. npx prisma db push                            makes the empty tables
//   3. node restore-backup.mjs <file> --restore      fills them and closes them to outsiders
//   4. Put the same two addresses on Render, under Environment
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { Writable } from 'node:stream';
import { openBackup, restoreShopData } from './utils/backup.js';

const [file, action, folder] = process.argv.slice(2);
if (!file || (action && !['--save', '--restore'].includes(action)) || (action === '--save' && !folder)) {
  console.log('Use: node restore-backup.mjs <file> [--save <folder> | --restore]');
  process.exit(1);
}

async function askPassword() {
  process.stdout.write('Backup password (not shown while you type): ');
  const hidden = new Writable({ write: (chunk, encoding, done) => done() });
  const input = readline.createInterface({ input: process.stdin, output: hidden, terminal: Boolean(process.stdin.isTTY) });
  const answer = await input.question('');
  input.close();
  console.log('');
  return answer;
}

try {
  const data = await openBackup(fs.readFileSync(file, 'utf8'), process.env.BACKUP_PASSWORD || (await askPassword()));
  console.log(`Backup made on ${new Date(data.madeAt).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata' })} (Indian time)`);
  for (const { name, count } of data.tables) console.log(`  ${name.padEnd(16)} ${count}`);

  if (action === '--save') {
    fs.mkdirSync(folder, { recursive: true });
    for (const { name, rows } of data.tables) fs.writeFileSync(path.join(folder, `${name}.json`), JSON.stringify(JSON.parse(rows), null, 2));
    console.log(`Saved to ${path.resolve(folder)}. These files are not locked: delete them when you are done.`);
  }
  if (action === '--restore') {
    const { default: prisma } = await import('./db.js');
    try {
      await restoreShopData(prisma, data);
      console.log('Everything was put back.');
    } finally {
      await prisma.$disconnect();
    }
  }
} catch (err) {
  console.error(`Stopped, nothing was changed: ${err.message}`);
  process.exitCode = 1;
}
