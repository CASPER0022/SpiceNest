// ==========================================
// BACKUP OF THE SHOP'S DATABASE
// Reads every table into one locked text file, and puts such a file back into an empty database.
// Sent every morning by utils/dailyBackup.js, opened with restore-backup.mjs.
// ==========================================
import { promisify } from 'node:util';
import { gzip, gunzip } from 'node:zlib';
import { scrypt, randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';

const FORMAT = 1;
// Not in the backup: checkouts that were not paid (the Privacy Policy promises to delete them after 90 days,
// and an emailed copy would stay), and the "already sent today" tables.
const LEFT_OUT = ['PendingCheckout', 'DailySummary', 'DailyBackup'];
const MIN_PASSWORD = 12;

const quoted = (name) => `"${String(name).replace(/"/g, '""')}"`;

// { format, madeAt, tables: [{ name, columns, count, rows }], sequences: [{ name, last }] }
// "rows" stays the text Postgres wrote, so every number and time goes back exactly as it was.
export async function readShopData(db) {
  const columns = await db.$queryRaw`
    SELECT c.relname::text AS "table", a.attname::text AS "column"
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_attribute a ON a.attrelid = c.oid
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped
    ORDER BY c.relname, a.attnum`;
  const names = [...new Set(columns.map((row) => row.table))].filter((name) => !LEFT_OUT.includes(name));
  if (names.length === 0) throw new Error('No tables found to back up');

  // One statement for all tables: everything is read at the same moment, so an order never comes without its items
  const rows = await db.$queryRawUnsafe(names.map((name, i) =>
    `SELECT ${i}::int AS "i", count(*)::int AS "count", coalesce(json_agg(whole_row)::text, '[]') AS "rows" FROM public.${quoted(name)} AS whole_row`).join(' UNION ALL '));
  // Order numbers go on from the last one used, even if that order was deleted
  const sequences = await db.$queryRaw`SELECT sequencename::text AS "name", last_value::text AS "last" FROM pg_sequences WHERE schemaname = 'public'`;

  return {
    format: FORMAT,
    madeAt: new Date().toISOString(),
    tables: names.map((name, i) => {
      const { count, rows: text } = rows.find((row) => row.i === i);
      return { name, columns: columns.filter((row) => row.table === name).map((row) => row.column), count, rows: text };
    }),
    sequences: sequences.filter((sequence) => sequence.last !== null)
  };
}

// ---------- Locking (AES-256-GCM, key made from the password with scrypt) ----------
const BEGIN = '-----BEGIN BACKUP-----';
const END = '-----END BACKUP-----';
const makeKey = (password, salt) => promisify(scrypt)(password, salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

// The password, or null when it is missing or too short to protect customers' details
export function usablePassword(password) {
  const clean = String(password || '').trim();
  return clean.length >= MIN_PASSWORD ? clean : null;
}

export async function lockBackup(data, password) {
  const secret = usablePassword(password);
  if (!secret) throw new Error(`The backup password needs at least ${MIN_PASSWORD} characters`);
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', await makeKey(secret, salt), iv);
  const locked = Buffer.concat([cipher.update(await promisify(gzip)(JSON.stringify(data))), cipher.final()]);
  const body = Buffer.concat([salt, iv, cipher.getAuthTag(), locked]).toString('base64').match(/.{1,76}/g).join('\n');
  const when = new Date(data.madeAt).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
  return `IDUKKI ORIGINS: BACKUP OF THE SHOP'S DATABASE
Made on ${when} (Indian time).
It is locked. It opens only with the backup password (BACKUP_PASSWORD on Render, under Environment).
To look inside or put it back: "node restore-backup.mjs" in the backend folder of the website's code.

${BEGIN}
${body}
${END}
`;
}

export async function openBackup(text, password) {
  const start = text.indexOf(BEGIN);
  const end = text.indexOf(END);
  if (start < 0 || end < start) throw new Error('This is not a complete backup file');
  const bytes = Buffer.from(text.slice(start + BEGIN.length, end), 'base64');
  let data;
  try {
    const decipher = createDecipheriv('aes-256-gcm', await makeKey(String(password || '').trim(), bytes.subarray(0, 16)), bytes.subarray(16, 28));
    decipher.setAuthTag(bytes.subarray(28, 44));
    data = JSON.parse(await promisify(gunzip)(Buffer.concat([decipher.update(bytes.subarray(44)), decipher.final()])));
  } catch {
    throw new Error('Wrong password, or the file is damaged');
  }
  if (data.format !== FORMAT) throw new Error(`This backup has format ${data.format}; this version of the code reads format ${FORMAT}`);
  return data;
}

// ---------- Putting it back ----------
// Into a database that has the tables (npx prisma db push) but no rows in them. All or nothing.
// Also closes the tables to everyone but this server, as in the first database.
export async function restoreShopData(db, data) {
  return db.$transaction(async (tx) => {
    const columns = await tx.$queryRaw`
      SELECT c.table_name::text AS "table", c.column_name::text AS "column"
      FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema, table_name)
      WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE'`;
    for (const table of data.tables) {
      const there = columns.filter((row) => row.table === table.name).map((row) => row.column);
      if (there.length === 0) throw new Error(`The table ${table.name} does not exist here. Create the tables first: npx prisma db push`);
      const missing = table.columns.filter((column) => !there.includes(column));
      if (missing.length > 0) throw new Error(`The table ${table.name} has no column ${missing.join(', ')} here`);
      const [{ used }] = await tx.$queryRawUnsafe(`SELECT EXISTS (SELECT 1 FROM public.${quoted(table.name)}) AS "used"`);
      if (used) throw new Error(`The table ${table.name} already has rows. A backup is only put into an empty database`);
    }

    // Tables that others point to go first (customers before their orders)
    const links = await tx.$queryRaw`
      SELECT child.relname::text AS "child", parent.relname::text AS "parent"
      FROM pg_constraint k JOIN pg_class child ON child.oid = k.conrelid JOIN pg_class parent ON parent.oid = k.confrelid
      WHERE k.contype = 'f' AND k.connamespace = 'public'::regnamespace AND k.conrelid <> k.confrelid`;
    const waiting = [...data.tables];
    while (waiting.length > 0) {
      const next = waiting.findIndex((table) => !links.some((link) => link.child === table.name && waiting.some((other) => other.name === link.parent)));
      if (next < 0) throw new Error('The tables point to each other in a circle');
      const [table] = waiting.splice(next, 1);
      const list = table.columns.map(quoted).join(', ');
      const name = `public.${quoted(table.name)}`;
      const added = await tx.$executeRawUnsafe(`INSERT INTO ${name} (${list}) SELECT ${list} FROM json_populate_recordset(null::${name}, $1::json)`, table.rows);
      if (added !== table.count) throw new Error(`${table.name}: ${added} of ${table.count} rows were put back`);
    }
    for (const { name, last } of data.sequences) {
      await tx.$queryRaw`SELECT setval(to_regclass(${`public.${quoted(name)}`}), ${last}::bigint)::text WHERE to_regclass(${`public.${quoted(name)}`}) IS NOT NULL`;
    }

    // Supabase lets outsiders read new tables through its own web address. Only this server may.
    const all = [...new Set(columns.map((row) => row.table))];
    for (const name of all) await tx.$executeRawUnsafe(`ALTER TABLE public.${quoted(name)} ENABLE ROW LEVEL SECURITY`);
    const outsiders = await tx.$queryRaw`SELECT rolname::text AS "role" FROM pg_roles WHERE rolname IN ('anon', 'authenticated')`;
    for (const { role } of outsiders) {
      await tx.$executeRawUnsafe(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${quoted(role)}`);
      await tx.$executeRawUnsafe(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${quoted(role)}`);
    }
    return data.tables.map(({ name, count }) => ({ name, count }));
  }, { maxWait: 10000, timeout: 120000 });
}
