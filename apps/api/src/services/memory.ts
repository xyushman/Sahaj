import type { Lang } from "@sahaj/types";

export interface MemoryTurn {
  role: "user" | "assistant";
  content: string;
  lang: Lang;
  at: number;
}

interface SessionMemory {
  turns: MemoryTurn[];
  updatedAt: number;
}

const SESSION_TTL_MS = 30 * 60 * 1000;
const MAX_TURNS = 12;
const MAX_SESSIONS = 2000;
const sessions = new Map<string, SessionMemory>();

export function historyFor(sessionId: string): MemoryTurn[] {
  const memory = sessions.get(sessionId);
  if (!memory) return [];
  if (Date.now() - memory.updatedAt > SESSION_TTL_MS) {
    sessions.delete(sessionId);
    return [];
  }
  return [...memory.turns];
}

export function rememberTurn(
  sessionId: string,
  userText: string,
  assistantText: string,
  lang: Lang,
): void {
  if (sessions.size >= MAX_SESSIONS) {
    const oldest = [...sessions.entries()].sort((a, b) => a[1].updatedAt - b[1].updatedAt)[0];
    if (oldest) sessions.delete(oldest[0]);
  }

  const memory = sessions.get(sessionId) ?? { turns: [], updatedAt: Date.now() };
  const now = Date.now();
  memory.turns.push({ role: "user", content: truncate(userText, 600), lang, at: now });
  memory.turns.push({ role: "assistant", content: truncate(assistantText, 900), lang, at: now });
  memory.turns = memory.turns.slice(-MAX_TURNS);
  memory.updatedAt = now;
  sessions.set(sessionId, memory);
}

export function clearSession(sessionId: string): void {
  sessions.delete(sessionId);
}

/**
 * Resolve "and for senior citizens?" / "iska documents?" into a standalone
 * retrieval query by borrowing the previous user question. Generation still
 * receives the raw message plus history; only retrieval consumes this.
 */
export function resolveFollowUp(sessionId: string, message: string): { query: string; isFollowUp: boolean } {
  const history = historyFor(sessionId);
  const lastUser = [...history].reverse().find((turn) => turn.role === "user");
  if (!lastUser) return { query: message, isFollowUp: false };

  const text = message.trim().toLowerCase();
  const isConnector =
    /^(and|also|what about|how about|instead|iska|iske|uska|uske|aur|toh|then|for (that|this)|same for)\b/u.test(text) ||
    /^(?:और|इसके बजाय|उसके लिए)(?=\s|$)/u.test(text);
  const hasPronoun =
    /\b(it|this|that|its|iska|iski|iske|uska|uske|usme|usmein|wo|voh|us account)\b/u.test(text) ||
    /(?:^|\s)(?:उस|उसका|उसकी|उसके|उसमें|उसे|इसका|इसकी|इसके|इसमें|इसे)(?=[\s।!?]|$)/u.test(text);
  const dependsOnPriorAmount =
    /\b(?:still charged|fee lagegi|every month|har mahin(?:e|a))\b/iu.test(text) ||
    /(?:^|\s)(?:हर महीने|बाद भी)(?=\s|$)/u.test(text);
  const isShort = text.split(/\s+/).length <= 5;

  if (!(isConnector || hasPronoun || dependsOnPriorAmount || isShort)) {
    return { query: message, isFollowUp: false };
  }

  return {
    query: `${message} ${lastUser.content}`,
    isFollowUp: true,
  };
}

function truncate(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}
