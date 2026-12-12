import { Pool } from 'pg';

let pool;

/** Lazily create the staging API pool; importing this module never connects. */
export function getPostgresPool() {
  if (pool) return pool;

  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error('DATABASE_URL is required to use the staging PostgreSQL adapter.');
  }
  const parsed = new URL(connectionString);
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error('DATABASE_URL must use the PostgreSQL protocol.');
  }

  pool = new Pool({
    connectionString,
    application_name: 'cm-library-express-staging',
    max: Number(process.env.PG_POOL_MAX || 8),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ssl: { rejectUnauthorized: true },
    // Existing Express SQL uses unqualified names. Keep its future adapter
    // scoped to the isolated schema without changing Supabase's public schema.
    options: '-c search_path=library_app,public',
  });
  pool.on('error', (error) => {
    // Never log connection strings, passwords, or full driver error messages.
    console.error('Unexpected PostgreSQL pool error:', error.code || 'connection_error');
  });
  return pool;
}

export async function query(text, values = []) {
  return getPostgresPool().query(text, values);
}

/** Run all reads and writes on one checked-out connection and one transaction. */
export async function withTransaction(work) {
  const client = await getPostgresPool().connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* preserve original error */ }
    throw error;
  } finally {
    client.release();
  }
}

export async function closePostgresPool() {
  if (!pool) return;
  const currentPool = pool;
  pool = undefined;
  await currentPool.end();
}
