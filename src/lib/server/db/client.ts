import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { env } from '$env/dynamic/private';
import * as schema from './schema';

const url = env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required for PostgreSQL.');

const client = postgres(url, {
  max: Number(env.PG_POOL_MAX ?? 8),
  idle_timeout: 20,
  connect_timeout: 10,
  ssl: env.NODE_ENV === 'production' ? 'require' : false,
});

export const db = drizzle(client, { schema });
export { client as sqlClient };
