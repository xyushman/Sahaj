import type { Citation, FactChip, Handoff, Segment } from "@sahaj/types";
import { env } from "../config";
import { getRedis } from "../redis";
import { normalizeQuery } from "./normalize";

export interface CachedAnswer {
  segments: Segment[];
  citations: Citation[];
  facts: FactChip[];
  followups: string[];
  handoff: Handoff | null;
  confidence: number;
  verification?: {
    citationAccuracy: number;
    numericFidelity: number;
    segmentsDropped: number;
  };
}

interface Entry {
  value: CachedAnswer;
  expiresAt: number;
}

const MAX_ENTRIES = 500;
const cache = new Map<string, Entry>();

export function cacheKey(
  message: string,
  lang: string,
  indexVersion: number,
  factRevision = 0,
): string {
  return `sahaj:answer:v2:${indexVersion}:${factRevision}:${lang}:${normalizeQuery(message).normalized}`;
}

export async function getCached(key: string): Promise<CachedAnswer | null> {
  if (!env.ANSWER_CACHE_ENABLED) return null;

  const local = cache.get(key);
  if (local && local.expiresAt > Date.now()) {
    // Refresh LRU position.
    cache.delete(key);
    cache.set(key, local);
    return local.value;
  }
  if (local) cache.delete(key);

  try {
    const raw = await getRedis().get(key);
    if (!raw) return null;
    return JSON.parse(raw) as CachedAnswer;
  } catch {
    return null;
  }
}

export async function setCached(key: string, value: CachedAnswer): Promise<void> {
  if (!env.ANSWER_CACHE_ENABLED) return;

  if (cache.size >= MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, {
    value,
    expiresAt: Date.now() + env.ANSWER_CACHE_TTL_SECONDS * 1000,
  });

  try {
    await getRedis().set(key, JSON.stringify(value), "EX", env.ANSWER_CACHE_TTL_SECONDS);
  } catch {
    // Local LRU is still warm.
  }
}

export function clearAnswerCache(): void {
  cache.clear();
}
