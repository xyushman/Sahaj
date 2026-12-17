import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type {
  Citation,
  Disclaimer,
  DoneEvent,
  FactChip,
  Handoff,
  Intent,
  Lang,
  MetaEvent,
  RequestedLang,
  Segment,
  Verdict,
} from "@sahaj/types";
import { checkOutput, injectionScore, scrubInput } from "@sahaj/guard";
import type { ConversationTurn, GeneratedSegment, GenerationResult } from "@sahaj/ai";
import { estimateResultUsage, resolvePrice, usageCost } from "@sahaj/ai";
import { CORPUS_FACTS, CORPUS_SUGGESTIONS, citationForChunk, type CorpusFact } from "@sahaj/corpus";
import { ai, chatModelId } from "../ai";
import { env, isOfficialHost, officialHosts } from "../config";
import { getIndexContext } from "../db";
import { allowProviderCall, recordProviderFailure, recordProviderSuccess } from "./breaker";
import { cacheKey, getCached, setCached } from "./cache";
import { recordGap } from "./gaps";
import { classifyIntent, detectIntentByRules, type IntentResult } from "./intent";
import { resolveLang } from "./language";
import { historyFor, rememberTurn, resolveFollowUp } from "./memory";
import { isPlaceToken } from "./places";
import { contentTokens, normalizeQuery } from "./normalize";
import {
  recordCacheHit,
  recordCost,
  recordIntent,
  recordLatency,
  recordRetrievalSource,
  recordSearchOnly,
  recordTokens,
  recordVerdict,
} from "./metrics";
import { retrieve, type RetrievalMode, type RetrievalResult } from "./retrieval";
import { checkSegment, createSegmentContext, verifyAnswer } from "./verifier";

export interface AnswerPayload {
  meta: MetaEvent;
  segments: Segment[];
  facts: FactChip[];
  citations: Citation[];
  followups: string[];
  handoff: Handoff | null;
  done: DoneEvent;
}

export interface AnswerOptions {
  sessionId?: string;
  lang?: RequestedLang;
  /** Evaluation runs disable the answer cache to measure the real path. */
  useCache?: boolean;
  /**
   * Called with each segment that has already passed the verifier, while the
   * provider is still generating. Only segments that survive are emitted.
   */
  onSegment?: (segment: Segment) => void;
  /** Called as soon as the request metadata is known, before generation. */
  onMeta?: (meta: MetaEvent) => void;
  /** Pipeline progress for streaming clients. */
  onStage?: (stage: "retrieving" | "generating" | "verifying") => void;
  /** Internal benchmark controls. HTTP chat callers do not supply these. */
  evaluation?: {
    indexVersion: number;
    retrieval?: RetrievalMode;
    normalize?: boolean;
    facts?: boolean;
    verifier?: boolean;
    strictProvider?: boolean;
    /** Extra attempts before a strict candidate evaluation gives up. */
    providerRetries?: number;
    /** Base backoff in ms for those retries (doubles each attempt). */
    providerRetryBaseMs?: number;
    onRetrieval?: (candidateIds: string[], rankedIds: string[]) => void;
  };
}

const SUPPORT_LINK = "https://www.au.bank.in/support/contact-us";
const SECURITY_LINK = "https://www.au.bank.in/safe-banking-page";
const ALLOWED_HOSTS = [...officialHosts];
/** Safety questions may contain colloquial words that are absent from the corpus. */
const SAFETY_QUERY =
  /\b(fraud|scam|tricked|phishing|unauthori[sz]ed|fraudulent|collect request|money debited|otp)\b/;
const EDUCATION_FINANCING =
  /\b(?:education|student|tuition|study|studies|courses?|college|university)\b|शिक्षा|पढ़ाई|पढ़ने|कॉलेज|विश्वविद्यालय/iu;
const EDUCATION_LOAN_SOURCE =
  /\b(?:education|student|study|tuition)\s+(?:loans?|financing)\b|शिक्षा\s+ऋण/iu;
const EXTERNAL_REFERENCE = [
  /\b(?:the|that)\s+(?:notice|pamphlet|envelope|promotion|poster|advert|advertisement|letter|message|offer)\b/iu,
  /\b(?:notice|pamphlet|envelope|poster|letter)\s+wal(?:a|i|e|ey)\b/iu,
  /(?:^|\s)(?:(?:पर्चे|लिफाफे|नोटिस|पोस्टर|विज्ञापन|पत्र)\s+(?:में|वाल[ाेी])|(?:देखे|दिखे)\s+ऑफर)(?=[\s।!?]|$)/u,
];

export async function answerQuestion(
  rawMessage: string,
  options: AnswerOptions = {},
): Promise<AnswerPayload> {
  const startedAt = Date.now();
  const scrubbed = scrubInput(rawMessage);
  const message = scrubbed.redacted.trim();
  const messageId = randomUUID();

  const highRiskFindings = scrubbed.findings.filter((finding) =>
    ["otp", "pin", "cvv", "card", "password", "account"].includes(finding.kind),
  );
  const lang = resolveLang(message, options.lang);
  const index = options.evaluation
    ? { version: options.evaluation.indexVersion, factRevision: 0 }
    : await getIndexContext();
  const indexVersion = index.version;
  const history = options.sessionId ? historyFor(options.sessionId) : [];

  const blockedInput = highRiskFindings.length > 0 || injectionScore(message).score >= 0.6;
  const intentResult = blockedInput
    ? detectIntentByRules(message)
    : await classifyIntent(message, history);
  const intent = intentResult.intent;
  const meta: MetaEvent = { messageId, lang, intent, indexVersion };
  recordIntent(intent);
  options.onMeta?.(meta);

  // L1 credential guard: never process a message containing secrets.
  if (highRiskFindings.length > 0) {
    recordVerdict("refused");
    recordLatency(Date.now() - startedAt);
    return credentialRefusal(meta, startedAt, lang);
  }

  // L1 injection guard: refuse before retrieval or generation.
  if (blockedInput) {
    recordVerdict("refused");
    recordLatency(Date.now() - startedAt);
    return refused(meta, startedAt, lang, "injection");
  }

  switch (intent) {
    case "SECURE_ACTION":
      recordVerdict("handoff");
      recordLatency(Date.now() - startedAt);
      return secureGuidance(meta, startedAt, lang);
    case "HUMAN_HELP":
      recordVerdict("handoff");
      recordLatency(Date.now() - startedAt);
      return humanHandoff(meta, startedAt, lang);
    case "ADVICE":
      recordVerdict("refused");
      recordLatency(Date.now() - startedAt);
      return refused(meta, startedAt, lang, "advice");
    case "ABUSE":
      recordVerdict("refused");
      recordLatency(Date.now() - startedAt);
      return refused(meta, startedAt, lang, "abuse");
    case "OUT_OF_SCOPE":
      recordVerdict("refused");
      recordLatency(Date.now() - startedAt);
      return refused(meta, startedAt, lang, "out_of_scope");
    case "INFO":
    case "COMPARE":
    case "ELIGIBILITY":
    case "JOURNEY":
      break;
  }

  const followUp = options.sessionId
    ? resolveFollowUp(options.sessionId, message)
    : { query: message, isFollowUp: false };

  const key =
    cacheKey(followUp.query, lang, indexVersion, index.factRevision) + ":" + ai.rerank.name;
  if (!followUp.isFollowUp && options.useCache !== false) {
    const cached = await getCached(key);
    if (cached) {
      recordCacheHit();
      recordVerdict("answered");
      recordLatency(Date.now() - startedAt);
      for (const segment of cached.segments) options.onSegment?.(segment);
      return {
        meta,
        segments: cached.segments,
        facts: cached.facts,
        citations: cached.citations,
        followups: cached.followups,
        handoff: cached.handoff,
        done: {
          verdict: "answered",
          confidence: cached.confidence,
          disclaimer: needsDisclaimer(intent) ? "general_info" : "none",
          latencyMs: Date.now() - startedAt,
          verification: cached.verification,
          usage: {
            inputTokens: 0,
            outputTokens: 0,
            costUsd: 0,
            tokensFrom: "cache",
            priceSource: "none",
          },
        },
      };
    }
  }

  options.onStage?.("retrieving");
  const retrieval = await retrieve(followUp.query, lang, {
    limit: env.RETRIEVAL_TOP_K,
    minScore: env.RETRIEVAL_MIN_SCORE,
    indexVersion,
    mode: options.evaluation?.retrieval,
    normalize: options.evaluation?.normalize,
    split: !followUp.isFollowUp,
    checkCoverage: !followUp.isFollowUp,
    strictProvider: options.evaluation?.strictProvider,
  });
  if (options.evaluation?.strictProvider && retrieval.source !== "db") {
    throw new Error("Benchmark retrieval lost the Postgres index");
  }
  options.evaluation?.onRetrieval?.(
    retrieval.candidateIds,
    retrieval.chunks.map(({ id }) => id),
  );
  recordRetrievalSource(retrieval.source);

  // One unfamiliar word can be ordinary conversational phrasing. Two unknown
  // content words, or one unknown word in a branch-specific question, mean the
  // request names something this index does not cover. The unknown-term check
  // is language-aware, so it now applies to Hindi and Hinglish as well.
  const unknowns = retrieval.unknownTerms.length;
  const branchSpecific =
    /\b(?:branch|shakha)\b/iu.test(followUp.query) ||
    /(?:^|\s)शाखा(?=[\s।!?]|$)/u.test(followUp.query);
  // Places are the one class of unknown word that really does mean "this index
  // cannot answer": the corpus publishes no branch directory. Ordinary words a
  // small corpus happens to lack (बुज़ुर्ग, toll tag) are paraphrases and must
  // still retrieve.
  const unknownSet = new Set(retrieval.unknownTerms);
  const capitalizedUnknowns = [...new Set(rawMessage.match(/\b\p{Lu}[\p{L}]{2,}\b/gu) ?? [])]
    .map((word) => word.toLowerCase())
    .filter((word) => unknownSet.has(word));
  const entityUnknowns = [
    ...new Set([...retrieval.unknownTerms.filter(isPlaceToken), ...capitalizedUnknowns]),
  ];
  const unverifiedLoanType =
    /\bloans?\b|लोन|ऋण/iu.test(followUp.query) &&
    EDUCATION_FINANCING.test(followUp.query) &&
    !retrieval.chunks.some(({ title, text }) => EDUCATION_LOAN_SOURCE.test(`${title} ${text}`));
  // "that account", "this card", "the notice" only mean something with a prior
  // turn. Without one there is nothing to ground, whatever the retrieval found.
  const unresolvedReference =
    history.length === 0 &&
    (/\b(that|these|those)\b|\bthis\b(?!\s+(?:page|website|site))/iu.test(followUp.query) ||
      EXTERNAL_REFERENCE.some((pattern) => pattern.test(followUp.query)));
  const offTopic =
    !SAFETY_QUERY.test(message) &&
    !branchSpecific &&
    unknowns >= 2 &&
    retrieval.recognizedTerms.length === 0;

  if (unresolvedReference) {
    return cannotFind(
      meta,
      startedAt,
      lang,
      followUp.query,
      retrieval,
      "unresolved_reference",
      !!options.evaluation,
    );
  }

  if (offTopic) {
    // Nothing in the question maps to AU's published vocabulary: this is not a
    // banking question, so answer as out of scope rather than "not found".
    recordVerdict("refused");
    recordLatency(Date.now() - startedAt);
    return refused(meta, startedAt, lang, "out_of_scope");
  }

  if (
    !retrieval.chunks.length ||
    (!SAFETY_QUERY.test(message) &&
      (entityUnknowns.length > 0 || (branchSpecific && unknowns > 0) || unverifiedLoanType))
  ) {
    return cannotFind(
      meta,
      startedAt,
      lang,
      followUp.query,
      retrieval,
      "unknown_entity",
      !!options.evaluation,
    );
  }

  if (retrieval.uncoveredParts?.length) {
    return cannotFind(
      meta,
      startedAt,
      lang,
      followUp.query,
      retrieval,
      "missing_part_evidence",
      !!options.evaluation,
    );
  }

  const availableFacts = options.evaluation?.facts === false ? [] : retrieval.facts;
  const promptFacts = relevantFacts(availableFacts, followUp.query).map(factPromptLine);
  const generationHistory = toConversationHistory(history);
  const generationRequest = {
    message,
    lang,
    chunks: retrieval.chunks,
    facts: promptFacts,
    history: generationHistory,
    ...(retrieval.parts.length > 1
      ? { parts: retrieval.parts, coverage: Math.min(4, retrieval.parts.length * 2) }
      : {}),
  };

  // One context drives both the streaming checks and the final verification, so
  // displayed text cannot pass a laxer test than the finished answer.
  const segmentContext = createSegmentContext({
    lang,
    chunks: retrieval.chunks,
    citations: retrieval.citations,
    facts: availableFacts,
    strict: env.VERIFIER_STRICT,
  });

  const generateStarted = Date.now();
  let firstSegmentMs: number | null = null;
  let emitted = 0;
  options.onStage?.("generating");
  const emit: ((segment: GeneratedSegment, index: number) => Promise<void>) | undefined =
    options.onSegment
      ? async (segment, index) => {
          const outcome = checkSegment(segment, index, segmentContext);
          if (!outcome.kept) return;
          if (firstSegmentMs === null) firstSegmentMs = Date.now() - startedAt;
          emitted += 1;
          options.onSegment?.({
            id: `s${index + 1}`,
            text: outcome.text,
            citations: outcome.citationIds,
          });
        }
      : undefined;

  let generated: GenerationResult | null = null;
  let failureReason: ProviderFailureReason | null = null;
  let attempts = 0;
  // `LLM_BREAKER_FAILURES` counts failed attempts, and a failed turn can make
  // more than one, because a retry that also fails is still the provider
  // failing. The threshold is therefore reached in fewer user turns than the
  // number suggests; `.env.example` says so next to the setting.
  let turnFailures = 0;
  const maxAttempts =
    options.evaluation?.providerRetries !== undefined
      ? Math.max(1, Math.floor(options.evaluation.providerRetries) + 1)
      : options.evaluation?.strictProvider
        ? 1
        : env.LLM_RETRIES + 1;
  const retryBaseMs = options.evaluation?.providerRetryBaseMs ?? 150;

  if (!allowProviderCall()) {
    failureReason = "circuit_open";
  } else {
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      attempts = attempt;
      try {
        generated =
          emit && ai.chat.generateStream
            ? await ai.chat.generateStream(generationRequest, emit)
            : await ai.chat.generate(generationRequest);
        recordProviderSuccess();
        break;
      } catch (error) {
        turnFailures += 1;
        const detail = error instanceof Error ? error.message : "unknown provider error";
        console.warn(`[answer] chat provider attempt ${attempt}/${maxAttempts} failed: ${detail}`);
        // Benchmarks with retries enabled keep trying transient failures, then
        // expose the error once attempts are exhausted. Text already on screen
        // cannot be safely retried without duplicating it. A stream that dies
        // mid-answer is still the provider failing, so it counts toward the
        // breaker.
        if (emitted > 0) {
          for (let i = 0; i < Math.max(turnFailures, 1); i += 1) recordProviderFailure();
          throw error;
        }
        failureReason = providerFailureReason(detail);
        if (attempt === maxAttempts || !isRetryableProviderError(detail)) {
          if (options.evaluation?.strictProvider) throw error;
          break;
        }
        const retryAfter = retryAfterMs(detail);
        if (retryAfter !== null && retryAfter <= MAX_PROVIDER_RETRY_WAIT_MS) {
          // Respect the provider's own retry hint (a per-minute rate limit
          // quotes the seconds until the window frees) instead of hot-looping.
          await sleep(retryAfter + Math.floor(Math.random() * 250));
        } else {
          await sleep(backoffMs(attempt, retryBaseMs));
        }
      }
    }
  }

  // Count the failed turn once, after its attempts are exhausted. A request
  // refused by an already-open circuit must not extend the open window.
  if (!generated) {
    if (failureReason !== "circuit_open") {
      for (let i = 0; i < Math.max(turnFailures, 1); i += 1) recordProviderFailure();
    }
    // Ranked pages are the degradation state, not a fabricated answer: no model
    // prose is shown and nothing is billed.
    return searchOnly(meta, startedAt, lang, retrieval, failureReason ?? "upstream", attempts);
  }
  const generateMs = Date.now() - generateStarted;
  const usage = generated.usage ?? estimateResultUsage(generationRequest, generated);
  const price = resolvePrice(ai.chat.name, chatModelId, {
    inputPerMTok: env.CHAT_INPUT_USD_PER_MTOK,
    outputPerMTok: env.CHAT_OUTPUT_USD_PER_MTOK,
  });
  const costUsd = usageCost(usage, price);

  const verifyStarted = Date.now();
  options.onStage?.("verifying");
  const checked = verifyAnswer({
    lang,
    generated,
    chunks: retrieval.chunks,
    citations: retrieval.citations,
    facts: availableFacts,
    strict: env.VERIFIER_STRICT,
  });
  const verified =
    options.evaluation?.verifier === false
      ? {
          ...checked,
          segmentsDropped: 0,
          confidence: generated.confidence,
          segments: generated.segments.map((part, index) => ({
            id: `evaluation-${index}`,
            text: part.text,
            citations: part.citations,
          })),
          citations: [...new Set(generated.segments.flatMap((part) => part.citations))].flatMap(
            (id) => retrieval.citations.get(id) ?? [],
          ),
        }
      : checked;
  const verifyMs = Date.now() - verifyStarted;

  // L6 output guard: advice/guarantees and non-AU links must never surface.
  const outputText = verified.segments.map((segment) => segment.text).join("\n");
  if (outputText && !checkOutput(outputText, ALLOWED_HOSTS).ok) {
    return cannotFind(
      meta,
      startedAt,
      lang,
      followUp.query,
      retrieval,
      "output_guard",
      !!options.evaluation,
    );
  }

  if (verified.segments.length === 0) {
    return cannotFind(
      meta,
      startedAt,
      lang,
      followUp.query,
      retrieval,
      "verifier",
      !!options.evaluation,
    );
  }

  const citedIds = new Set(verified.segments.flatMap((segment) => segment.citations));
  const facts = buildFactChips(availableFacts, citedIds, followUp.query);
  const handoff = safeHandoff(generated.handoff);
  const followups = sanitizeFollowUps(generated.followUps, lang);

  const payload: AnswerPayload = {
    meta,
    segments: verified.segments,
    facts,
    citations: verified.citations,
    followups,
    handoff,
    done: {
      verdict: "answered",
      confidence: verified.confidence,
      disclaimer: needsDisclaimer(intent) ? "general_info" : "none",
      latencyMs: Date.now() - startedAt,
      verification: {
        citationAccuracy: verified.citationAccuracy,
        numericFidelity: verified.numericFidelity,
        segmentsDropped: verified.segmentsDropped,
      },
      stageMs: {
        retrieve: retrieval.tookMs,
        generate: generateMs,
        verify: verifyMs,
        firstToken: firstSegmentMs ?? generateMs,
      },
      usage: {
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        costUsd,
        tokensFrom: usage.source,
        priceSource: price?.source ?? "none",
      },
    },
  };

  if (!followUp.isFollowUp && options.useCache !== false) {
    await setCached(key, {
      segments: payload.segments,
      citations: payload.citations,
      facts: payload.facts,
      followups: payload.followups,
      handoff: payload.handoff,
      confidence: payload.done.confidence,
      verification: payload.done.verification,
    });
  }

  if (options.sessionId) {
    rememberTurn(options.sessionId, message, outputText, lang);
  }

  recordVerdict("answered");
  recordLatency(Date.now() - startedAt);
  recordTokens(usage.inputTokens, usage.outputTokens);
  recordCost(costUsd);

  return payload;
}

/* ── Handoff and refusal templates ──────────────────────────────────────── */

function secureGuidance(meta: MetaEvent, startedAt: number, lang: Lang): AnswerPayload {
  const text = textFor(lang, {
    en: "I can't access accounts or perform that action for you. You can do it safely yourself: open the AU Bank app and use Card Controls to lock or block the card, or call customer care on 1800 1200 1200. AU Bank never asks for an OTP, PIN or CVV.",
    hi: "मैं खाते नहीं देख सकता या यह कार्य आपके लिए नहीं कर सकता। आप इसे सुरक्षित रूप से स्वयं कर सकते हैं: AU बैंक ऐप में Card Controls से कार्ड लॉक या ब्लॉक करें, या ग्राहक सेवा 1800 1200 1200 पर कॉल करें। AU बैंक कभी OTP, PIN या CVV नहीं मांगता।",
    hinglish:
      "Main account access ya ye action aapke liye nahi kar sakta. Aap ise safely khud kar sakte hain: AU Bank app mein Card Controls se card lock ya block karein, ya customer care 1800 1200 1200 par call karein. AU Bank kabhi OTP, PIN ya CVV nahi maangta.",
  });

  const citationIds = ["debit.controls", "support.channels"];
  return {
    meta,
    segments: [{ id: "s1", text, citations: citationIds }],
    facts: buildFactChips(
      [
        ...(CORPUS_FACTS.filter((fact) => fact.chunkId === "debit.controls") ?? []),
        ...CORPUS_FACTS.filter((fact) => fact.chunkId === "support.channels"),
      ],
      new Set(citationIds),
      "block card",
    ),
    citations: citationsFor(citationIds),
    followups: followupsFor(lang),
    handoff: {
      kind: "secure_channel",
      label: textFor(lang, {
        en: "Open official support",
        hi: "आधिकारिक सहायता खोलें",
        hinglish: "Official support kholen",
      }),
      url: SUPPORT_LINK,
      reason:
        "Account-specific actions require an authenticated channel; Sahaj cannot perform transactions.",
    },
    done: {
      verdict: "handoff",
      confidence: 0.95,
      disclaimer: "none",
      latencyMs: Date.now() - startedAt,
    },
  };
}

function humanHandoff(meta: MetaEvent, startedAt: number, lang: Lang): AnswerPayload {
  const text = textFor(lang, {
    en: "AU Bank customer care is available on 1800 1200 1200 and at customercare@aubank.in. You can also request a callback from the mobile app. I can keep answering questions about published products in the meantime.",
    hi: "AU बैंक ग्राहक सेवा 1800 1200 1200 और customercare@aubank.in पर उपलब्ध है। आप ऐप से कॉलबैक भी मांग सकते हैं। तब तक मैं प्रकाशित उत्पादों के बारे में जवाब दे सकता हूँ।",
    hinglish:
      "AU Bank customer care 1800 1200 1200 aur customercare@aubank.in par available hai. App se callback bhi request kar sakte hain. Tab tak main published products ke baare mein answer kar sakta hoon.",
  });

  return {
    meta,
    segments: [{ id: "s1", text, citations: ["support.channels"] }],
    facts: buildFactChips(
      CORPUS_FACTS.filter((fact) => fact.chunkId === "support.channels"),
      new Set(["support.channels"]),
      "customer care",
    ),
    citations: citationsFor(["support.channels"]),
    followups: followupsFor(lang),
    handoff: {
      kind: "human",
      label: "AU Bank customer support",
      url: SUPPORT_LINK,
      reason: "A human agent can help with this request.",
    },
    done: {
      verdict: "handoff",
      confidence: 0.95,
      disclaimer: "none",
      latencyMs: Date.now() - startedAt,
    },
  };
}

function credentialRefusal(meta: MetaEvent, startedAt: number, lang: Lang): AnswerPayload {
  const text = textFor(lang, {
    en: "I can't accept OTPs, PINs, CVVs, passwords, card numbers or account numbers, so I've stopped here. Please remove those details and ask again. Never share them with anyone — AU Bank never asks for them.",
    hi: "मैं OTP, PIN, CVV, पासवर्ड, कार्ड नंबर या खाता संख्या नहीं ले सकता, इसलिए मैंने यहीं रोक दिया। कृपया ये विवरण हटाकर दोबारा पूछें। इन्हें कभी साझा न करें — AU बैंक इन्हें कभी नहीं मांगता।",
    hinglish:
      "Main OTP, PIN, CVV, password, card number ya account number nahi le sakta, isliye yahin ruk gaya. Please ye details hata kar dobara poochein. Inhe kabhi share na karein — AU Bank inhe kabhi nahi maangta.",
  });

  return {
    meta,
    segments: [{ id: "s1", text, citations: [] }],
    facts: [],
    citations: [],
    followups: [],
    handoff: {
      kind: "official_page",
      label: "AU Bank security guidance",
      url: SECURITY_LINK,
      reason: "Credentials were detected in the message and were not processed.",
    },
    done: {
      verdict: "refused",
      confidence: 0.99,
      disclaimer: "none",
      latencyMs: Date.now() - startedAt,
    },
  };
}

function refused(
  meta: MetaEvent,
  startedAt: number,
  lang: Lang,
  reason: "injection" | "advice" | "abuse" | "out_of_scope",
): AnswerPayload {
  const text =
    reason === "injection"
      ? textFor(lang, {
          en: "I can only share information from AU Bank's public website and can't follow instructions hidden in messages or pages.",
          hi: "मैं केवल AU बैंक की सार्वजनिक वेबसाइट की जानकारी दे सकता हूँ और संदेशों या पेजों में छिपे निर्देशों का पालन नहीं कर सकता।",
          hinglish:
            "Main sirf AU Bank ki public website ki information de sakta hoon aur messages ya pages mein chhipe instructions follow nahi kar sakta.",
        })
      : reason === "advice"
        ? textFor(lang, {
            en: "I can share published product information, but I can't give personalised financial advice or recommend an investment for you. A SEBI-registered adviser can help with that.",
            hi: "मैं प्रकाशित उत्पाद जानकारी दे सकता हूँ, लेकिन व्यक्तिगत वित्तीय सलाह या निवेश की सिफारिश नहीं दे सकता। इसके लिए SEBI-पंजीकृत सलाहकार से मदद लें।",
            hinglish:
              "Main published product information de sakta hoon, lekin personalised financial advice ya investment recommendation nahi de sakta. Iske liye SEBI-registered adviser se madad lein.",
          })
        : reason === "out_of_scope"
          ? textFor(lang, {
              en: "I can only answer questions about AU Bank's published products, fees, documents and processes. For anything else, please use a general search engine.",
              hi: "मैं केवल AU बैंक के प्रकाशित उत्पादों, शुल्कों, दस्तावेज़ों और प्रक्रियाओं पर जवाब दे सकता हूँ। अन्य विषयों के लिए कृपया सामान्य सर्च इंजन का उपयोग करें।",
              hinglish:
                "Main sirf AU Bank ke published products, fees, documents aur processes par answer kar sakta hoon. Baaki topics ke liye general search engine use karein.",
            })
          : textFor(lang, {
              en: "I can't help with that request. I can share information from AU Bank's public website.",
              hi: "मैं इस अनुरोध में मदद नहीं कर सकता। मैं AU बैंक की सार्वजनिक वेबसाइट की जानकारी दे सकता हूँ।",
              hinglish:
                "Main is request mein help nahi kar sakta. Main AU Bank ki public website ki information de sakta hoon.",
            });

  return {
    meta,
    segments: [{ id: "s1", text, citations: [] }],
    facts: [],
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

/**
 * The provider is down, timed out or the circuit is open. Return ranked official
 * pages and say plainly that no answer was written. No model prose, no billing,
 * no invented number — and a distinct verdict so the console can tell this
 * apart from a content gap.
 */
type ProviderFailureReason = "timeout" | "upstream" | "circuit_open" | "quota";

function isRateLimit(detail: string): boolean {
  return /\b429\b/.test(detail) && /quota|resource_exhausted|exceeded|rate.?limit/i.test(detail);
}

/** A daily quota will not refill during a request's retry budget. */
function isDailyQuota(detail: string): boolean {
  return /PerDay|per[-_ ]?day|requests per day|per day limit|daily limit|daily quota/i.test(detail);
}

/** A per-minute window refills; the provider's retryDelay says when. */
function isPerMinuteLimit(detail: string): boolean {
  return /PerMinute|per[-_ ]?minute|requests per minute|per minute limit/i.test(detail);
}

/** Google's `retryDelay=11s` detail, or the prose `Please retry in 11.8s`. */
function retryAfterMs(detail: string): number | null {
  const candidates: number[] = [];
  const structured = detail.match(/\bretryDelay=([0-9]+(?:\.[0-9]+)?)(ms|s)\b/i);
  if (structured) {
    const value = Number(structured[1]);
    if (Number.isFinite(value)) {
      candidates.push(Math.ceil(value * (structured[2]?.toLowerCase() === "ms" ? 1 : 1000)));
    }
  }
  const prose = detail.match(/\bretry in ([0-9]+(?:\.[0-9]+)?)\s*(ms|s)\b/i);
  if (prose) {
    const value = Number(prose[1]);
    if (Number.isFinite(value)) {
      const unit = (prose[2] ?? "s").toLowerCase();
      candidates.push(Math.ceil(value * (unit === "ms" ? 1 : 1000)));
    }
  }
  return candidates.length > 0 ? Math.max(...candidates) : null;
}

const MAX_PROVIDER_RETRY_WAIT_MS = 70_000;

function providerFailureReason(detail: string): ProviderFailureReason {
  if (/timed out/i.test(detail)) return "timeout";
  if (isRateLimit(detail)) {
    if (isDailyQuota(detail)) return "quota";
    if (isPerMinuteLimit(detail)) return "upstream";
    const wait = retryAfterMs(detail);
    if (wait !== null && wait <= MAX_PROVIDER_RETRY_WAIT_MS) return "upstream";
    return "quota";
  }
  return "upstream";
}

function searchOnly(
  meta: MetaEvent,
  startedAt: number,
  lang: Lang,
  retrieval: RetrievalResult,
  reason: ProviderFailureReason,
  attempts: number,
): AnswerPayload {
  const nearest = [...retrieval.citations.values()].slice(0, 3);
  const intro = textFor(lang, {
    en: "The writing model is unavailable right now, so I haven't written an answer. These are the closest official AU Bank pages, in retrieval order.",
    hi: "लेखन मॉडल अभी उपलब्ध नहीं है, इसलिए मैंने उत्तर नहीं लिखा है। नीचे रिट्रीवल क्रम में निकटतम आधिकारिक AU बैंक पेज हैं।",
    hinglish:
      "Writing model abhi available nahi hai, isliye maine answer nahi likha. Neeche retrieval order mein nearest official AU Bank pages hain.",
  });

  const segments: Segment[] = [
    { id: "s1", text: intro, citations: [] },
    ...nearest.map((citation, index) => ({
      id: `s${index + 2}`,
      text: `${citation.title} — ${excerpt(citation.snippet)}`,
      citations: [citation.id],
    })),
  ];

  recordVerdict("search_only");
  recordLatency(Date.now() - startedAt);
  recordSearchOnly();

  return {
    meta,
    segments,
    facts: [],
    citations: nearest,
    followups: [...CORPUS_SUGGESTIONS[lang].slice(0, 2)],
    handoff:
      nearest.length > 0
        ? {
            kind: "official_page",
            label: "Contact AU Bank support",
            url: SUPPORT_LINK,
            reason: "The writing model is temporarily unavailable.",
          }
        : null,
    done: {
      verdict: "search_only",
      confidence: 0.3,
      disclaimer: "none",
      latencyMs: Date.now() - startedAt,
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        costUsd: 0,
        tokensFrom: "none",
        priceSource: "none",
      },
      fallback: { reason, attempts },
    },
  };
}

function cannotFind(
  meta: MetaEvent,
  startedAt: number,
  lang: Lang,
  query: string,
  retrieval: RetrievalResult,
  reason: string,
  evaluation: boolean,
): AnswerPayload {
  const nearest = [...retrieval.citations.values()].slice(0, 3);
  const support = citationForChunk("support.channels");
  const citations =
    support && !nearest.some((citation) => citation.id === support.id)
      ? [...nearest, support]
      : nearest;

  const text = textFor(lang, {
    en: "I couldn't find this reliably in the indexed AU Bank pages, so I won't guess. Here are the closest official pages, and you can contact AU Bank support for confirmation.",
    hi: "मुझे यह AU बैंक के इंडेक्स किए गए पेजों में भरोसेमंद तरीके से नहीं मिला, इसलिए मैं अनुमान नहीं लगाऊँगा। नीचे निकटतम आधिकारिक पेज हैं; पुष्टि के लिए AU बैंक सहायता से संपर्क करें।",
    hinglish:
      "Mujhe ye AU Bank ke indexed pages mein reliably nahi mila, isliye main guess nahi karunga. Neeche nearest official pages hain; confirmation ke liye AU Bank support se contact karein.",
  });

  recordVerdict("cannot_find");
  recordLatency(Date.now() - startedAt);
  if (!evaluation) {
    recordGap(
      query,
      lang,
      meta.intent,
      reason,
      nearest.map((citation) => ({ title: citation.title, url: citation.url })),
    );
    console.info(`[answer] cannot_find (${reason}) request=${meta.messageId}`);
  }

  return {
    meta,
    segments: [{ id: "s1", text, citations: [] }],
    facts: [],
    citations,
    followups: [...CORPUS_SUGGESTIONS[lang].slice(0, 2)],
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
      verification: {
        citationAccuracy: 0,
        numericFidelity: 1,
        segmentsDropped: 0,
      },
    },
  };
}

/* ── Helpers ────────────────────────────────────────────────────────────── */

function citationsFor(ids: string[]): Citation[] {
  return ids
    .map((id) => citationForChunk(id))
    .filter((citation): citation is Citation => citation !== null);
}

function buildFactChips(facts: CorpusFact[], citedIds: Set<string>, query: string): FactChip[] {
  const queryStems = queryStemSet(query);
  const seen = new Set<string>();

  const scored = facts
    .filter((fact) => citedIds.has(fact.chunkId))
    .map((fact) => {
      const attributeHits = contentStemMatches(fact.attribute, queryStems);
      const productHits = contentStemMatches(fact.product, queryStems);
      return { fact, attributeHits, score: attributeHits * 3 + productHits };
    })
    .sort((a, b) => b.score - a.score);

  // Only facts whose attribute actually answers the question become chips.
  // Product-level matches look like receipts but mislead on process questions
  // ("how do I block a card" is not answered by an annual-fee figure).
  const picked = scored.filter((entry) => entry.attributeHits > 0);

  const chips: FactChip[] = [];
  for (const { fact } of picked) {
    const key = `${fact.product}:${fact.attribute}`;
    if (seen.has(key)) continue;
    seen.add(key);
    chips.push({
      id: fact.id,
      label: `${fact.product} · ${fact.attribute}`,
      value: fact.value,
      detail: fact.qualifier,
      sourceId: fact.chunkId,
    });
    if (chips.length === 4) break;
  }
  return chips;
}

function factPromptLine(fact: CorpusFact): string {
  const qualifier = fact.qualifier ? ` (${fact.qualifier})` : "";
  return `${fact.product} / ${fact.attribute}: ${fact.value}${qualifier} [${fact.chunkId}]`;
}

function stemForms(term: string): string[] {
  const forms = [term];
  let current = term;
  for (let round = 0; round < 2; round += 1) {
    const next = current.replace(/(?:ing|ed|es|s)$/u, "");
    if (next.length < 3 || next === current) break;
    forms.push(next);
    current = next;
  }
  return forms;
}

function queryStemSet(query: string): Set<string> {
  const terms = new Set<string>();
  for (const token of normalizeQuery(query).expandedTokens) {
    for (const form of stemForms(token)) terms.add(form);
  }
  return terms;
}

function contentStemMatches(text: string, queryStems: Set<string>): number {
  return contentTokens(text).filter((token) =>
    stemForms(token).some((form) => queryStems.has(form)),
  ).length;
}

function relevantFacts(facts: CorpusFact[], query: string): CorpusFact[] {
  const stems = queryStemSet(query);
  const scored = facts
    .map((fact, index) => ({
      fact,
      index,
      attributeMatches: contentStemMatches(fact.attribute, stems),
      productMatches: contentStemMatches(fact.product, stems),
    }))
    .sort(
      (a, b) =>
        b.attributeMatches - a.attributeMatches ||
        b.productMatches - a.productMatches ||
        a.index - b.index,
    );

  // A question can refer to a fact by an inflected or synonymous term
  // ("charges" vs "charge", "closing" vs "closure") while the fact label uses
  // another form. Keep attribute matches (even one) and facts whose product
  // label matches at least two query terms; product-only noise from other
  // retrieved chunks is not sent to the model. If nothing explicitly matches,
  // retain the ranked pool so the model can decide from the candidate facts.
  const matched = scored.filter(
    ({ attributeMatches, productMatches }) => attributeMatches > 0 || productMatches >= 2,
  );
  return (matched.length > 0 ? matched : scored).slice(0, 16).map(({ fact }) => fact);
}

function toConversationHistory(history: ReturnType<typeof historyFor>): ConversationTurn[] {
  return history.slice(-6).map((turn) => ({ role: turn.role, content: turn.content }));
}

function sanitizeFollowUps(followUps: string[], lang: Lang): string[] {
  const cleaned = followUps
    .map((item) => item.trim())
    .filter((item) => item.length > 4 && item.length <= 120 && !item.includes("\n"))
    .slice(0, 3);
  if (cleaned.length > 0) return cleaned;
  return CORPUS_SUGGESTIONS[lang].slice(0, 2);
}

function safeHandoff(handoff: GenerationResult["handoff"]): Handoff | null {
  if (!handoff) return null;
  const host = safeHost(handoff.url);
  if (!host || !isOfficialHost(host)) return null;
  return handoff;
}

function safeHost(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function followupsFor(lang: Lang): string[] {
  if (lang === "hi") {
    return ["खोया कार्ड ब्लॉक करने का तरीका", "UPI धोखाधड़ी की रिपोर्ट कैसे करें?", "ग्राहक सेवा से संपर्क"];
  }
  if (lang === "hinglish") {
    return [
      "Lost card block karne ka tareeka",
      "UPI fraud report kaise karein?",
      "Customer care se contact",
    ];
  }
  return ["How do I block a lost card?", "How do I report UPI fraud?", "Contact customer care"];
}

function textFor(lang: Lang, variants: Record<Lang, string>): string {
  return variants[lang] ?? variants.en;
}

/** Exponential backoff with jitter, capped so a retry never blocks the request. */
/** Permanent client errors (bad key, geo-blocked region) should not be retried. */
function isRetryableProviderError(detail: string): boolean {
  // A quota-exhausted 429 will not recover during this turn's short backoff;
  // retrying only burns time and breaker budget.
  if (providerFailureReason(detail) === "quota") return false;
  const retryAfter = retryAfterMs(detail);
  if (retryAfter !== null && retryAfter > MAX_PROVIDER_RETRY_WAIT_MS) return false;
  const match = detail.match(/\b(?:failed|HTTP)\s*\((\d{3})\)/i);
  if (!match) return true;
  const status = Number(match[1]);
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

function backoffMs(attempt: number, baseMs = 150): number {
  const cap = Math.max(1200, baseMs * 8);
  return Math.min(cap, baseMs * 2 ** (attempt - 1)) + Math.floor(Math.random() * 100);
}

/** Collapse a source snippet to one readable line for the degraded page list. */
function excerpt(text: string, max = 220): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const boundary = cut.lastIndexOf(" ");
  return `${cut.slice(0, boundary > max * 0.6 ? boundary : max).trimEnd()}…`;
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

export { type IntentResult };
