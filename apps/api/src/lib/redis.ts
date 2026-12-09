import { Redis, type RedisOptions } from "ioredis";
import { env } from "../config/env.js";

const usesTls = env.REDIS_URL.startsWith("rediss://");

const baseRedisOpts: RedisOptions = {
  ...(usesTls ? { tls: {} } : {}),
  connectTimeout: 5_000,
  lazyConnect: env.IS_VERCEL,
};

export const redis: Redis | null = env.HAS_REDIS
  ? new Redis(env.REDIS_URL, {
      ...baseRedisOpts,
      maxRetriesPerRequest: 3,
      enableReadyCheck: true,
    })
  : null;

export const redisPub: Redis | null = env.HAS_REDIS
  ? new Redis(env.REDIS_URL, {
      ...baseRedisOpts,
      maxRetriesPerRequest: 3,
    })
  : null;

export const redisSub: Redis | null = env.HAS_REDIS
  ? new Redis(env.REDIS_URL, {
      ...baseRedisOpts,
      maxRetriesPerRequest: null,
    })
  : null;

for (const client of [redis, redisPub, redisSub]) {
  client?.on("error", (err) => {
    console.warn("Redis client warning:", err.message);
  });
}

export function getBullConnectionOptions() {
  const url = new URL(env.REDIS_URL);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username ? decodeURIComponent(url.username) : undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
    ...(url.protocol === "rediss:" ? { tls: {} } : {}),
    maxRetriesPerRequest: null as null,
  };
}

const RELEASE_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

export function seatLockKey(seatId: string): string {
  return `seatlock:lock:seat:${seatId}`;
}

export async function acquireSeatLocks(
  seatIds: string[],
  token: string,
  ttlMs: number,
): Promise<{ acquired: boolean; conflictedSeatId?: string }> {
  if (!redis) {
    // Graceful fallback: Layer 2 PostgreSQL SELECT FOR UPDATE + partial unique index guard concurrency
    return { acquired: true };
  }

  // Sort deterministically to eliminate multi-seat lock ordering deadlocks
  const sorted = [...new Set(seatIds)].sort();
  const acquiredKeys: string[] = [];

  for (const seatId of sorted) {
    const key = seatLockKey(seatId);
    const res = await redis.set(key, token, "PX", ttlMs, "NX");
    if (res !== "OK") {
      await Promise.all(
        acquiredKeys.map((k) => redis.eval(RELEASE_LOCK_LUA, 1, k, token)),
      );
      return { acquired: false, conflictedSeatId: seatId };
    }
    acquiredKeys.push(key);
  }

  return { acquired: true };
}

export async function releaseSeatLocks(
  seatIds: string[],
  token?: string,
): Promise<void> {
  if (!redis) return;
  const unique = [...new Set(seatIds)];
  if (unique.length === 0) return;

  if (token) {
    await Promise.all(
      unique.map((seatId) =>
        redis.eval(RELEASE_LOCK_LUA, 1, seatLockKey(seatId), token),
      ),
    );
  } else {
    await redis.del(...unique.map((id) => seatLockKey(id)));
  }
}

export async function closeRedisConnections(): Promise<void> {
  await Promise.allSettled(
    [redis, redisPub, redisSub].filter(Boolean).map((c) => c!.quit()),
  );
}
