import { env } from "../config";
import { getRedis } from "../redis";

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

interface Window {
  count: number;
  resetAt: number;
}

const windows = new Map<string, Window>();
const MAX_KEYS = 5000;

/**
 * Fixed-window limiter. Redis is used when it is available so multiple API
 * instances share the budget; the in-process window keeps the demo safe when
 * Redis is not running. Keys are scoped by minute to bound memory.
 */
export async function consumeRateLimit(key: string, limit: number): Promise<RateLimitResult> {
  if (!env.RATE_LIMIT_ENABLED) {
    return { allowed: true, limit, remaining: limit, retryAfterSeconds: 0 };
  }

  const now = Date.now();
  const minute = Math.floor(now / 60_000);
  const windowKey = `${key}:${minute}`;

  const redis = await consumeRedis(windowKey, limit);
  if (redis) return redis;

  return consumeLocal(windowKey, limit, now);
}

async function consumeRedis(windowKey: string, limit: number): Promise<RateLimitResult | null> {
  try {
    const redis = getRedis();
    if (redis.status === "wait") await redis.connect();
    const count = await redis.incr(windowKey);
    if (count === 1) await redis.expire(windowKey, 70);
    const ttl = await redis.ttl(windowKey);
    return {
      allowed: count <= limit,
      limit,
      remaining: Math.max(0, limit - count),
      retryAfterSeconds: count <= limit ? 0 : Math.max(1, ttl),
    };
  } catch {
    return null;
  }
}

function consumeLocal(windowKey: string, limit: number, now: number): RateLimitResult {
  if (windows.size >= MAX_KEYS) {
    const oldest = windows.keys().next().value;
    if (oldest) windows.delete(oldest);
  }

  const existing = windows.get(windowKey);
  const window =
    existing && existing.resetAt > now
      ? existing
      : { count: 0, resetAt: Math.ceil((now + 1) / 60_000) * 60_000 };

  window.count += 1;
  windows.set(windowKey, window);

  return {
    allowed: window.count <= limit,
    limit,
    remaining: Math.max(0, limit - window.count),
    retryAfterSeconds:
      window.count <= limit ? 0 : Math.max(1, Math.ceil((window.resetAt - now) / 1000)),
  };
}

export async function checkChatRateLimit(
  sessionId: string,
  ip: string,
): Promise<{ session: RateLimitResult; ip: RateLimitResult; allowed: boolean; retryAfter: number }> {
  const [session, ipResult] = await Promise.all([
    consumeRateLimit(`rl:session:${sessionId}`, env.RATE_LIMIT_PER_SESSION_PER_MIN),
    consumeRateLimit(`rl:ip:${ip}`, env.RATE_LIMIT_PER_IP_PER_MIN),
  ]);

  return {
    session,
    ip: ipResult,
    allowed: session.allowed && ipResult.allowed,
    retryAfter: Math.max(session.retryAfterSeconds, ipResult.retryAfterSeconds),
  };
}
