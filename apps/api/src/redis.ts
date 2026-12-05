import Redis from "ioredis";
import { env } from "./config";

let client: Redis | undefined;

export function getRedis(): Redis {
  if (!client) {
    client = new Redis(env.REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 800,
      enableOfflineQueue: false,
    });
    // Redis is optional in local demos; swallow connection errors here.
    client.on("error", () => undefined);
  }
  return client;
}

export async function pingRedis(): Promise<"ok" | "down"> {
  try {
    const redis = getRedis();
    if (redis.status === "wait") await redis.connect();
    const pong = await redis.ping();
    return pong === "PONG" ? "ok" : "down";
  } catch {
    return "down";
  }
}

export async function closeRedis(): Promise<void> {
  if (client) {
    client.disconnect();
    client = undefined;
  }
}
