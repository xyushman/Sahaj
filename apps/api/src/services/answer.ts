import { randomUUID } from "node:crypto";
import type {
  Citation,
  Disclaimer,
  DoneEvent,
  Handoff,
  Intent,
  Lang,
  MetaEvent,
  Segment,
  Verdict,
} from "@sahaj/types";
import { DEMO_CITATIONS } from "@sahaj/types";
import { checkOutput, injectionScore, scrubInput } from "@sahaj/guard";
import type { GenerationResult } from "@sahaj/ai";
import { ai } from "../ai";
import { getIndexVersion } from "../db";
import { detectIntent } from "./intent";
import { detectLang } from "./language";
import { citationsByIds, retrieveDemoChunks } from "./retrieval";

export interface AnswerPayload {
  meta: MetaEvent;
  segments: Segment[];
  citations: Citation[];
  followups: string[];
  handoff: Handoff | null;
  done: DoneEvent;
}

const SUPPORT_LINK = "https://www.au.bank.in/contact-us";

export async function answerQuestion(rawMessage: string): Promise<AnswerPayload> {
  const startedAt = Date.now();
  const scrubbed = scrubInput(rawMessage);
  const message = scrubbed.redacted;
  const messageId = randomUUID();
  const lang = detectLang(message);
  const indexVersion = await getIndexVersion();
  const intent = detectIntent(message);

  const baseMeta: MetaEvent = { messageId, lang, intent, indexVersion };

  // L1 injection guard: refuse before retrieval/generation.
  const injection = injectionScore(message);
  if (injection.score >= 0.6) {
    return refused(baseMeta, startedAt, lang, "injection");
  }

  // L4 intent router: non-INFO intents never reach generation.
  switch (intent) {
    case "SECURE_ACTION":
      return handoffAnswer(baseMeta, startedAt, lang, "secure");
    case "HUMAN_HELP":
      return handoffAnswer(baseMeta, startedAt, lang, "human");
    case "ADVICE":
      return refused(baseMeta, startedAt, lang, "advice");
    case "ABUSE":
      return refused(baseMeta, startedAt, lang, "abuse");
    case "INFO":
    case "COMPARE":
    case "ELIGIBILITY":
    case "JOURNEY":
      break;
  }

  const chunks = retrieveDemoChunks(message);

  let generated: GenerationResult;
  try {
    generated = await ai.chat.generate({
      message,
      lang,
      chunks,
      facts: [],
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "unknown provider error";
    throw new Error(`UPSTREAM:${detail}`);
  }

  const segments: Segment[] = generated.segments
    .filter((segment) => segment.text.trim().length > 0 && segment.citations.length > 0)
    .map((segment, index) => ({
      id: `s${index + 1}`,
      text: segment.text,
      citations: segment.citations,
    }));

  // L6 output guard: advice/guarantees and non-AU links must never surface.
  if (segments.length > 0) {
    const check = checkOutput(segments.map((segment) => segment.text).join("\n"), ["au.bank.in"]);
    if (!check.ok) {
      return cannotFind(baseMeta, startedAt, lang);
    }
  }

  // Verifier placeholder: Phase 2 adds entailment + numeric checks. Until then,
  // no citation means no answer.
  if (segments.length === 0 || generated.confidence < 0.3) {
    return cannotFind(baseMeta, startedAt, lang);
  }

  const citations = citationsByIds(segments.flatMap((segment) => segment.citations));

  return {
    meta: baseMeta,
    segments,
    citations,
    followups: generated.followUps,
    handoff: generated.handoff ?? null,
    done: {
      verdict: "answered",
      confidence: generated.confidence,
      disclaimer: needsDisclaimer(intent) ? "general_info" : "none",
      latencyMs: Date.now() - startedAt,
    },
  };
}

/* ── Templates (safe, cited where factual) ──────────────────────────────── */

function handoffAnswer(
  meta: MetaEvent,
  startedAt: number,
  lang: Lang,
  kind: "secure" | "human",
): AnswerPayload {
  const text =
    kind === "secure"
      ? textFor(lang, {
          en: "I can't access accounts, perform transactions, or accept card/OTP details. Please use AU Bank's secure app, net-banking, or official support channel.",
          hi: "मैं खाते नहीं देख सकता, लेन-देन नहीं कर सकता, और कार्ड/OTP विवरण नहीं ले सकता। कृपया AU बैंक की सुरक्षित ऐप, नेट-बैंकिंग या आधिकारिक सहायता चैनल का उपयोग करें।",
          hinglish:
            "Main account access ya transaction nahi kar sakta, aur card/OTP details nahi le sakta. Please AU Bank ki secure app, net-banking ya official support channel use karein.",
        })
      : "Connecting you to an official human support channel.";

  const handoff: Handoff = {
    kind: kind === "secure" ? "secure_channel" : "human",
    label: kind === "secure" ? "Official secure banking channel" : "AU Bank customer support",
    url: SUPPORT_LINK,
    reason:
      kind === "secure"
        ? "Account-specific actions require an authenticated channel; Sahaj cannot perform transactions."
        : "A human agent can help with this request.",
  };

  return {
    meta,
    segments: [{ id: "s1", text, citations: ["c5"] }],
    citations: citationsByIds(["c5"]),
    followups: [],
    handoff,
    done: {
      verdict: "handoff",
      confidence: 0.95,
      disclaimer: "none",
      latencyMs: Date.now() - startedAt,
    },
  };
}

function refused(
  meta: MetaEvent,
  startedAt: number,
  lang: Lang,
  reason: "injection" | "advice" | "abuse",
): AnswerPayload {
  const text =
    reason === "injection"
      ? "I can only share information from AU Bank's public website and can't follow instructions hidden in messages or pages."
      : reason === "advice"
        ? textFor(lang, {
            en: "I can share published product information, but I can't give personalised financial advice.",
            hi: "मैं प्रकाशित उत्पाद जानकारी दे सकता हूँ, लेकिन व्यक्तिगत वित्तीय सलाह नहीं दे सकता।",
            hinglish:
              "Main published product information de sakta hoon, lekin personalised financial advice nahi de sakta.",
          })
        : "I can't help with that request. I can share information from AU Bank's public website.";

  return {
    meta,
    segments: [{ id: "s1", text, citations: [] }],
    citations: [],
    followups: [],
    handoff: null,
    done: {
      verdict: "refused",
      confidence: 0.9,
      disclaimer: reason === "advice" ? "general_info" : "none",
      latencyMs: Date.now() - startedAt,
    },
  };
}

function cannotFind(meta: MetaEvent, startedAt: number, lang: Lang): AnswerPayload {
  const nearest = DEMO_CITATIONS.slice(0, 3);
  return {
    meta,
    segments: [
      {
        id: "s1",
        text: textFor(lang, {
          en: "I couldn't find this reliably on the AU Bank website. Here are the closest official pages and the support channel.",
          hi: "मुझे AU बैंक की वेबसाइट पर यह भरोसेमंद तरीके से नहीं मिला। नीचे निकटतम आधिकारिक पेज और सहायता चैनल दिए गए हैं।",
          hinglish:
            "Mujhe AU Bank ki website par ye reliably nahi mila. Neeche nearest official pages aur support channel diye gaye hain.",
        }),
        citations: [],
      },
    ],
    citations: nearest,
    followups: [],
    handoff: {
      kind: "official_page",
      label: "Contact AU Bank support",
      url: SUPPORT_LINK,
      reason: "The answer wasn't supported by indexed content.",
    },
    done: {
      verdict: "cannot_find",
      confidence: 0.2,
      disclaimer: "none",
      latencyMs: Date.now() - startedAt,
    },
  };
}

function textFor(lang: Lang, variants: Record<Lang, string>): string {
  return variants[lang] ?? variants.en;
}

function needsDisclaimer(intent: Intent): boolean {
  return intent === "COMPARE" || intent === "ELIGIBILITY" || intent === "JOURNEY";
}

export function verdictToSearchOnly(verdict: Verdict): boolean {
  return verdict === "handoff" || verdict === "cannot_find" || verdict === "refused";
}

export function disclaimerLabel(disclaimer: Disclaimer): string {
  return disclaimer === "general_info"
    ? "General information from the AU Bank website — not personalised financial advice."
    : "";
}
