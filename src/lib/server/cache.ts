import { env } from '$env/dynamic/private';
import { createClient, type RedisClientType } from 'redis';

type Entry = { value: unknown; expiresAt: number };
const memory = new Map<string, Entry>();
let redis: RedisClientType | undefined;
let connection: Promise<RedisClientType | undefined> | undefined;

async function getRedis() {
  if (!env.REDIS_URL) return undefined;
  if (redis?.isReady) return redis;
  connection ??= (async () => {
    try {
      redis = createClient({ url: env.REDIS_URL });
      redis.on('error', () => {});
      await redis.connect();
      return redis;
    } catch {
      redis = undefined;
      return undefined;
    } finally { connection = undefined; }
  })();
  return connection;
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  const client = await getRedis();
  if (client) {
    const value = await client.get(key);
    return value === null ? null : JSON.parse(value) as T;
  }
  const entry = memory.get(key);
  if (!entry || entry.expiresAt <= Date.now()) { memory.delete(key); return null; }
  return entry.value as T;
}

export async function cacheSet(key: string, value: unknown, ttlSeconds: number) {
  const client = await getRedis();
  if (client) await client.set(key, JSON.stringify(value), { EX: ttlSeconds });
  else memory.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
}
