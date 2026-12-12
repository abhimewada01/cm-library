import 'dotenv/config';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { once } from 'node:events';
import { getPostgresPool, withTransaction } from '../server/postgresPool.mjs';

const TABLES = [
  'users', 'libraries', 'subscriptions', 'library_subscription_orders',
  'students', 'attendance', 'notices', 'refresh_tokens', 'pin_resets',
  'fee_payments', 'expenses', 'push_devices', 'user_alerts',
  'privacy_consents', 'data_deletion_requests', 'fee_payment_submissions',
];
const REQUIRED_TABLES = new Set(TABLES.filter((name) => name !== 'library_subscription_orders'));
const BOOLEAN_FIELDS = new Set(['active', 'revoked']);
const DATE_FIELDS = new Set(['expiry_date', 'starts_on', 'ends_on', 'paid_on', 'spent_on']);
const TIMESTAMP_FIELDS = new Set([
  'created_at', 'submitted_at', 'reviewed_at', 'requested_at', 'check_in_at',
  'check_out_at', 'paid_at', 'updated_at', 'granted_at', 'read_at',
]);

function parseArgs(argv) {
  const options = {
    apply: argv.includes('--apply'),
    confirmStaging: argv.includes('--confirm-staging'),
    source: process.env.DB_PATH || 'server/data/library.sqlite',
  };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--source') options.source = argv[++i];
  }
  options.source = resolve(options.source);
  return options;
}

function assertStagingTarget() {
  const connectionString = process.env.DATABASE_URL?.trim();
  const expectedRef = process.env.SUPABASE_STAGING_PROJECT_REF?.trim();
  if (!connectionString) throw new Error('DATABASE_URL is required for import mode.');
  if (!expectedRef) throw new Error('Set SUPABASE_STAGING_PROJECT_REF before import mode.');
  const target = new URL(connectionString);
  const identity = `${target.hostname} ${decodeURIComponent(target.username)}`.toLowerCase();
  if (!identity.includes(expectedRef.toLowerCase())) {
    throw new Error('DATABASE_URL does not identify SUPABASE_STAGING_PROJECT_REF; refusing to write.');
  }
}

function normalizeDate(value) {
  if (value === null || value === undefined || value === '') return null;
  return String(value).slice(0, 10);
}

function normalizeTimestamp(value) {
  if (value === null || value === undefined || value === '') return null;
  const text = String(value);
  if (/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?:\.\d+)?$/.test(text)) {
    return `${text.replace(' ', 'T')}Z`;
  }
  if (/^\d{4}-\d\d-\d\dT/.test(text) && !/(?:Z|[+-]\d\d:\d\d)$/.test(text)) {
    return `${text}Z`;
  }
  return text;
}

function prepareRow(table, sourceRow, sourceColumns) {
  const row = { ...sourceRow };
  delete row.__sqlite_rowid;
  if (table === 'users' && row.active !== undefined) row.active = Boolean(row.active);
  if (table === 'refresh_tokens' && row.revoked !== undefined) row.revoked = Boolean(row.revoked);
  if (table === 'push_devices' && row.active !== undefined) row.active = Boolean(row.active);
  for (const [key, value] of Object.entries(row)) {
    if (BOOLEAN_FIELDS.has(key)) row[key] = Boolean(value);
    else if (DATE_FIELDS.has(key)) row[key] = normalizeDate(value);
    else if (TIMESTAMP_FIELDS.has(key)) row[key] = normalizeTimestamp(value);
  }
  if (table === 'libraries') {
    if (!sourceColumns.includes('subscription_status')) row.subscription_status = 'pending';
    if (!sourceColumns.includes('expiry_date')) row.expiry_date = null;
  }
  if (table === 'subscriptions') row.legacy_rowid = sourceRow.__sqlite_rowid;
  return row;
}

async function upsert(client, table, row) {
  const columns = Object.keys(row);
  if (!columns.includes('id')) throw new Error(`Source ${table} row has no id.`);
  const values = columns.map((column) => row[column]);
  const parameters = columns.map((_, index) => `$${index + 1}`).join(', ');
  const updates = columns.filter((column) => column !== 'id');
  const conflict = updates.length
    ? `DO UPDATE SET ${updates.map((column) => `${column} = EXCLUDED.${column}`).join(', ')}`
    : 'DO NOTHING';
  await client.query(
    `INSERT INTO library_app.${table} (${columns.join(', ')}) VALUES (${parameters}) ON CONFLICT (id) ${conflict}`,
    values,
  );
}

async function updateDerivedSubscriptionFields(client, sourceColumns) {
  const missingStatus = !sourceColumns.get('libraries')?.has('subscription_status');
  const missingExpiry = !sourceColumns.get('libraries')?.has('expiry_date');
  if (!missingStatus && !missingExpiry) return;
  const assignments = [];
  if (missingExpiry) assignments.push('expiry_date = latest.ends_on');
  if (missingStatus) {
    assignments.push(`subscription_status = CASE
      WHEN latest.payment_status = 'paid' AND latest.ends_on >= (now() AT TIME ZONE 'Asia/Kolkata')::date THEN 'active'
      WHEN latest.payment_status = 'paid' THEN 'expired'
      ELSE 'pending' END`);
  }
  await client.query(`
    WITH latest AS (
      SELECT DISTINCT ON (library_id) library_id, ends_on, payment_status
      FROM library_app.subscriptions
      ORDER BY library_id, created_at DESC, legacy_rowid DESC NULLS LAST, id DESC
    )
    UPDATE library_app.libraries AS l
    SET ${assignments.join(', ')}
    FROM latest
    WHERE latest.library_id = l.id
  `);
}

async function consumeExport(source, client = null) {
  const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  const child = spawn(python, ['scripts/sqlite_to_postgres_export.py', source], {
    cwd: process.cwd(),
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
  const close = once(child, 'close');
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const counts = new Map(TABLES.map((table) => [table, 0]));
  const sourceColumns = new Map();
  const presentTables = new Set();

  for await (const line of lines) {
    if (!line) continue;
    const event = JSON.parse(line);
    if (event.kind === 'missing_optional') continue;
    if (event.kind === 'table') {
      presentTables.add(event.table);
      sourceColumns.set(event.table, new Set(event.columns));
      continue;
    }
    if (event.kind !== 'row' || !counts.has(event.table)) throw new Error('Unexpected SQLite export record.');
    counts.set(event.table, counts.get(event.table) + 1);
    if (client) await upsert(client, event.table, prepareRow(event.table, event.row, [...sourceColumns.get(event.table)]));
  }
  const [code, signal] = await close;
  if (code !== 0) throw new Error(`SQLite export process failed (${signal || code}): ${stderr.trim()}`);
  for (const required of REQUIRED_TABLES) {
    if (!presentTables.has(required)) throw new Error(`Required SQLite table is missing: ${required}`);
  }
  if (client) await updateDerivedSubscriptionFields(client, sourceColumns);
  return counts;
}

async function verifyTarget(client, sourceCounts) {
  const targetCounts = new Map();
  for (const table of TABLES) {
    const result = await client.query(`SELECT count(*)::bigint AS count FROM library_app.${table}`);
    const actual = Number(result.rows[0].count);
    const expected = sourceCounts.get(table);
    targetCounts.set(table, actual);
    if (actual !== expected) {
      throw new Error(`Row count mismatch for ${table}: source=${expected}, target=${actual}. Transaction rolled back.`);
    }
  }
  return targetCounts;
}

const options = parseArgs(process.argv.slice(2));
if (!existsSync(options.source)) throw new Error(`SQLite source file not found: ${options.source}`);

if (!options.apply) {
  const counts = await consumeExport(options.source);
  console.log(JSON.stringify({ mode: 'dry-run', sqliteSource: options.source, sourceRowCounts: Object.fromEntries(counts) }, null, 2));
  console.log('No PostgreSQL connection was opened. Pass --apply --confirm-staging only after approval to import.');
  process.exitCode = 0;
} else {
  if (!options.confirmStaging) throw new Error('Import mode requires --confirm-staging.');
  assertStagingTarget();
  const pool = getPostgresPool();
  try {
    const schemaCheck = await pool.query("SELECT count(*)::int AS count FROM information_schema.tables WHERE table_schema='library_app' AND table_type='BASE TABLE'");
    if (schemaCheck.rows[0].count !== TABLES.length) {
      throw new Error(`Expected ${TABLES.length} library_app tables. Apply and review the staging schema first.`);
    }

    let importedCounts;
    let verifiedCounts;
    await withTransaction(async (client) => {
      importedCounts = await consumeExport(options.source, client);
      verifiedCounts = await verifyTarget(client, importedCounts);
    });
    console.log(JSON.stringify({ mode: 'imported', stagingProjectRef: process.env.SUPABASE_STAGING_PROJECT_REF, sourceRowCounts: Object.fromEntries(importedCounts), targetRowCounts: Object.fromEntries(verifiedCounts) }, null, 2));
  } finally {
    await pool.end();
  }
}
