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
 * Canonical product/subject phrases used to carry context into an elliptical
 * follow-up ("and its UPI limits?", "uske benefits?"). Longest phrase wins so
 * "digital savings account" is not reduced to "savings account".
 */
const SUBJECT_PHRASES: Array<[string, string]> = (
  [
    ["digital savings account", "digital savings account"],
    ["digital savings acount", "digital savings account"],
    ["digital savings", "digital savings account"],
    ["digital account", "digital savings account"],
    ["digital bachat khata", "digital savings account"],
    ["डिजिटल बचत खाता", "digital savings account"],
    ["डिजिटल बचत खाते", "digital savings account"],
    ["सैलरी खाता", "salary account"],
    ["सैलरी खाते", "salary account"],
    ["वेतन खाता", "salary account"],
    ["वेतन खाते", "salary account"],
    ["वेतन खात", "salary account"],
    ["salary account", "salary account"],
    ["salary acount", "salary account"],
    ["salary khata", "salary account"],
    ["savings account", "savings account"],
    ["savings acount", "savings account"],
    ["saving account", "savings account"],
    ["बचत खाता", "savings account"],
    ["बचत खाते", "savings account"],
    ["बचत खात", "savings account"],
    ["current account", "current account"],
    ["current acount", "current account"],
    ["चालू खाता", "current account"],
    ["चालू खाते", "current account"],
    ["चालू खात", "current account"],
    ["fixed deposit", "fixed deposit"],
    ["fixed deposits", "fixed deposit"],
    ["फिक्स्ड डिपॉज़िट", "fixed deposit"],
    ["फिक्स्ड डिपॉजिट", "fixed deposit"],
    ["सावधि जमा", "fixed deposit"],
    ["एफडी", "fixed deposit"],
    ["fd", "fixed deposit"],
    ["recurring deposit", "recurring deposit"],
    ["recurring deposits", "recurring deposit"],
    ["आवर्ती जमा", "recurring deposit"],
    ["आरडी", "recurring deposit"],
    ["rd", "recurring deposit"],
    ["अल्टुरा क्रेडिट कार्ड", "altura credit card"],
    ["अल्टुरा कार्ड", "altura credit card"],
    ["altura credit card", "altura credit card"],
    ["altura card", "altura credit card"],
    ["credit card", "credit card"],
    ["क्रेडिट कार्ड", "credit card"],
    ["debit card", "debit card"],
    ["डेबिट कार्ड", "debit card"],
    ["home loan", "home loan"],
    ["housing loan", "home loan"],
    ["होम लोन", "home loan"],
    ["गृह ऋण", "home loan"],
    ["आवास ऋण", "home loan"],
    ["personal loan", "personal loan"],
    ["पर्सनल लोन", "personal loan"],
    ["gold loan", "gold loan"],
    ["गोल्ड लोन", "gold loan"],
    ["fastag", "fastag"],
    ["फास्टैग", "fastag"],
    ["toll tag", "fastag"],
    ["health insurance", "health insurance"],
    ["स्वास्थ्य बीमा", "health insurance"],
    ["insurance", "insurance"],
    ["बीमा", "insurance"],
    ["nre account", "nri account"],
    ["nro account", "nri account"],
    ["nri account", "nri account"],
    ["पते का प्रमाण", "address proof"],
    ["पता प्रमाण", "address proof"],
    ["पते के प्रमाण", "address proof"],
    ["बिजली का बिल", "address proof"],
    ["बिजली बिल", "address proof"],
    ["address proof", "address proof"],
    ["electricity bill", "address proof"],
    ["utility bill", "address proof"],
  ] satisfies Array<[string, string]>
).sort((a, b) => b[0].length - a[0].length);

function subjectFrom(text: string): string | null {
  const lower = text.toLowerCase();
  let chosen: string | null = null;
  let chosenLength = 0;
  let chosenGeneric = true;
  for (const [phrase, canonical] of SUBJECT_PHRASES) {
    const matched = /^[\x20-\x7e]+$/.test(phrase)
      ? new RegExp(`(?<![a-z0-9])${phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9])`, "i").test(lower)
      : lower.includes(phrase);
    if (!matched) continue;
    const generic = canonical === "insurance";
    // "FD deposit insurance" is a fixed-deposit question, not an insurance
    // question. Product nouns outrank a bare topic noun; otherwise longest
    // phrase wins so "digital savings account" beats "savings account".
    if (
      chosen === null ||
      (chosenGeneric && !generic) ||
      (chosenGeneric === generic && phrase.length > chosenLength)
    ) {
      chosen = canonical;
      chosenLength = phrase.length;
      chosenGeneric = generic;
    }
  }
  return chosen;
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

  const previousSubject = subjectFrom(lastUser.content);
  const currentSubject = subjectFrom(message);
  const namesNewTopic = Boolean(currentSubject && previousSubject && currentSubject !== previousSubject);
  // "its UPI limits" names UPI, but the pronoun keeps the previous product as
  // the frame. Without one, a different product is a new question, not a
  // follow-up, and should not inherit the old product.
  if (namesNewTopic && !(hasPronoun && previousSubject)) {
    return { query: message, isFollowUp: false };
  }

  const useContext = previousSubject
    ? hasPronoun || !currentSubject || isConnector || dependsOnPriorAmount || isShort
    : isConnector || hasPronoun || dependsOnPriorAmount || isShort;
  if (!useContext) return { query: message, isFollowUp: false };

  return {
    query: previousSubject ? `${previousSubject} ${message}` : `${message} ${lastUser.content}`,
    isFollowUp: true,
  };
}

function truncate(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}
