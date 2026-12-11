import { randomUUID } from "node:crypto";
import type { Intent, Lang } from "@sahaj/types";

export interface GapRecord {
  id: string;
  query: string;
  lang: Lang;
  intent: Intent;
  reason: string;
  count: number;
  firstSeen: string;
  lastSeen: string;
  nearest: Array<{ title: string; url: string }>;
}

const MAX_GAPS = 500;
const gaps = new Map<string, GapRecord>();

function gapKey(query: string, lang: Lang): string {
  return `${lang}:${query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()}`;
}

export function recordGap(
  query: string,
  lang: Lang,
  intent: Intent,
  reason: string,
  nearest: Array<{ title: string; url: string }>,
): void {
  const key = gapKey(query, lang);
  const existing = gaps.get(key);
  const now = new Date().toISOString();

  if (existing) {
    existing.count += 1;
    existing.lastSeen = now;
    existing.reason = reason;
    existing.nearest = nearest;
    return;
  }

  if (gaps.size >= MAX_GAPS) {
    const oldest = [...gaps.entries()].sort((a, b) => a[1].lastSeen.localeCompare(b[1].lastSeen))[0];
    if (oldest) gaps.delete(oldest[0]);
  }

  gaps.set(key, {
    id: randomUUID(),
    query,
    lang,
    intent,
    reason,
    count: 1,
    firstSeen: now,
    lastSeen: now,
    nearest,
  });
}

export function listGaps(limit = 50): GapRecord[] {
  return [...gaps.values()]
    .sort((a, b) => b.count - a.count || b.lastSeen.localeCompare(a.lastSeen))
    .slice(0, limit);
}

export function clearGaps(): void {
  gaps.clear();
}
