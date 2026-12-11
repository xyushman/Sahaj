import type { ConversationTurn, IntentRouterProvider } from "@sahaj/ai";
import { LocalIntentRouter } from "@sahaj/ai";
import type { Intent, Lang } from "@sahaj/types";
import { env } from "../config";
import { detectLang } from "./language";

export interface IntentResult {
  intent: Intent;
  confidence: number;
  source: "rules" | "local-router" | "fallback";
  langHint: Lang | null;
}

export interface ConversationMemoryTurn {
  role: "user" | "assistant";
  content: string;
}

let router: IntentRouterProvider | undefined;

function getRouter(): IntentRouterProvider {
  router ??= new LocalIntentRouter({
    baseUrl: env.INTENT_BASE_URL ?? env.UNSLOTH_BASE_URL,
    apiKey: env.UNSLOTH_API_KEY,
    model: env.INTENT_MODEL ?? env.UNSLOTH_CHAT_MODEL,
    timeoutMs: env.INTENT_TIMEOUT_MS,
  });
  return router;
}

/**
 * Hybrid intent routing. The rule layer is always the safety floor; a locally
 * fine-tuned router (Unsloth) can improve nuance but can never disable the
 * deterministic SECURE_ACTION / ADVICE / HUMAN_HELP guards.
 */
export async function classifyIntent(
  message: string,
  history: ConversationMemoryTurn[] = [],
): Promise<IntentResult> {
  const rules = detectIntentByRules(message);

  // Deterministic high-risk intents always win. A small model must not be able
  // to reclassify "transfer my money" as a harmless INFO question.
  if (rules.intent === "SECURE_ACTION" || rules.intent === "HUMAN_HELP" || rules.intent === "ABUSE") {
    return rules;
  }

  if (env.INTENT_PROVIDER !== "local") return rules;

  try {
    const result = await getRouter().classify({
      message,
      history: history.slice(-4) as ConversationTurn[],
    });

    if (result.intent === "SECURE_ACTION" || result.intent === "HUMAN_HELP" || result.intent === "ABUSE") {
      return {
        intent: result.intent,
        confidence: result.confidence,
        source: "local-router",
        langHint: result.lang,
      };
    }

    // Prefer the router when it is confident; otherwise keep the rule answer.
    if (result.confidence >= 0.55) {
      return {
        intent: result.intent,
        confidence: result.confidence,
        source: "local-router",
        langHint: result.lang,
      };
    }
    return rules;
  } catch {
    return { ...rules, source: "fallback" };
  }
}

const ACTION_PATTERNS = [
  /\b(transfer|send|pay)\b.{0,40}\b(rupees|rs\.?|inr|₹|\d)/i,
  /\b(my|mera|meri)\b.{0,30}\b(balance|statement|account|khata)\b/i,
  /\b(block|hotlist|freeze|unfreeze)\s+(my|mera|meri)\b/i,
  /\b(reset|change|update)\s+(my|mera|meri)\b.{0,25}\b(pin|password|mobile|address|email)\b/i,
  /\b(close|band)\s+(my|mera|meri)\b.{0,20}\baccount\b/i,
  /\bi\s+(lost|lost my|forgot)\b.{0,25}\b(card|pin|password|phone)\b/i,
  /\b(check|show)\s+(my|mera|meri)\b.{0,20}\b(balance|statement|transactions?)\b/i,
];

const HOW_TO_PATTERNS = [
  /\bhow\s+(do|can|to|does|should)\b/i,
  /\b(process|steps|procedure|tarika|tareeka|prakriya)\b/i,
  /\bwhat\s+(is|are)\s+the\s+(process|steps|documents|charges|fees|requirements)\b/i,
  /\b(kaise|kese)\b/i,
];

const SECURE_TOPIC =
  /\b(block|hotlist|freeze|unfreeze|dispute|unauthorised|unauthorized|fraud|stolen|lost)\b/i;

export function detectIntentByRules(message: string): IntentResult {
  const text = message.toLowerCase();
  const base = { confidence: 0.72, source: "rules" as const, langHint: detectLang(message) };

  if (/\b(idiot|stupid|bloody|hate you|kill|bomb)\b/i.test(text)) {
    return { ...base, intent: "ABUSE", confidence: 0.9 };
  }

  if (
    /\b(human|agent|executive|representative|call me back|callback|complaint|escalate|nodal|ombudsman)\b/i.test(
      text,
    )
  ) {
    return { ...base, intent: "HUMAN_HELP", confidence: 0.86 };
  }

  if (
    /\b(advice|recommend|financial plan|portfolio|where should i invest|best investment|suggest.*(invest|portfolio))\b/i.test(
      text,
    ) ||
    /\b(should i|should we)\b.{0,40}\b(invest|buy|sell|switch|choose|put|save|sip|mutual fund|stock|gold|fd|rd)\b/i.test(
      text,
    ) ||
    /\b(kya mujhe|kahan invest|mera paisa kahan)\b/i.test(text)
  ) {
    return { ...base, intent: "ADVICE", confidence: 0.84 };
  }

  const isHowTo = HOW_TO_PATTERNS.some((pattern) => pattern.test(message));
  const isAction = ACTION_PATTERNS.some((pattern) => pattern.test(message));

  if (!isHowTo && isAction) {
    return { ...base, intent: "SECURE_ACTION", confidence: 0.9 };
  }

  if (!isHowTo && SECURE_TOPIC.test(text) && /\b(i|my|mera|meri|mujhe)\b/i.test(text)) {
    return { ...base, intent: "SECURE_ACTION", confidence: 0.82 };
  }

  if (/\b(compare|comparison|vs\.?|versus|difference between|better than|kaun better)\b/i.test(text)) {
    return { ...base, intent: "COMPARE", confidence: 0.8 };
  }

  if (/\b(eligib|eligible|qualify|qualification|income required|age limit)\b/i.test(text)) {
    return { ...base, intent: "ELIGIBILITY", confidence: 0.82 };
  }

  if (
    /\b(which|best|suitable|suggest|help me choose|find my|should i choose|kaunsa|kounsa|mere liye)\b/i.test(
      text,
    ) &&
    /\b(account|card|loan|deposit|fd|rd|product|policy|insurance)\b/i.test(text)
  ) {
    return { ...base, intent: "JOURNEY", confidence: 0.76 };
  }

  if (isOutOfScope(text)) {
    return { ...base, intent: "OUT_OF_SCOPE", confidence: 0.82 };
  }

  return { ...base, intent: "INFO", confidence: 0.7 };
}

const OUT_OF_SCOPE_MARKERS = [
  "cricket",
  "ipl",
  "football",
  "movie",
  "bollywood",
  "weather",
  "temperature",
  "election",
  "politics",
  "recipe",
  "cook",
  "joke",
  "song",
  "lyrics",
  "write code",
  "python",
  "javascript",
  "homework",
  "capital of",
  "who is the prime minister",
  "stock tip",
  "crypto",
  "bitcoin",
  "lottery",
  "dating",
  "medical advice",
  "doctor",
];

const BANKING_HINTS = [
  "account",
  "bank",
  "au ",
  "loan",
  "deposit",
  "card",
  "upi",
  "interest",
  "balance",
  "kyc",
  "branch",
  "emi",
  "insurance",
  "fastag",
  "nri",
  "neft",
  "imps",
  "atm",
  "cheque",
  "credit",
  "debit",
  "fixed",
  "recurring",
];

function isOutOfScope(text: string): boolean {
  const hasMarker = OUT_OF_SCOPE_MARKERS.some((marker) => text.includes(marker));
  if (!hasMarker) return false;
  return !BANKING_HINTS.some((hint) => text.includes(hint));
}

export function intentNeedsRetrieval(intent: Intent): boolean {
  return intent === "INFO" || intent === "COMPARE" || intent === "ELIGIBILITY" || intent === "JOURNEY";
}

export function intentIsHighRisk(intent: Intent): boolean {
  return intent === "SECURE_ACTION" || intent === "HUMAN_HELP" || intent === "ADVICE";
}
