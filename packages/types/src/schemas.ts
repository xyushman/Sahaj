import { z } from "zod";
import {
  CRAWL_STATUSES,
  DISCLAIMERS,
  ERROR_CODES,
  FEEDBACK_REASONS,
  HANDOFF_KINDS,
  INPUT_MODES,
  INTENTS,
  LANGS,
  PAGE_TYPES,
  REQUESTED_LANGS,
  ROLES,
  SSE_EVENTS,
  VERDICTS,
} from "./enums";

/* ── Primitives ─────────────────────────────────────────────────────────── */

export const LangSchema = z.enum(LANGS);
export const RequestedLangSchema = z.enum(REQUESTED_LANGS);
export const IntentSchema = z.enum(INTENTS);
export const VerdictSchema = z.enum(VERDICTS);
export const RoleSchema = z.enum(ROLES);
export const CrawlStatusSchema = z.enum(CRAWL_STATUSES);
export const ErrorCodeSchema = z.enum(ERROR_CODES);
export const FeedbackReasonSchema = z.enum(FEEDBACK_REASONS);
export const InputModeSchema = z.enum(INPUT_MODES);
export const HandoffKindSchema = z.enum(HANDOFF_KINDS);
export const PageTypeSchema = z.enum(PAGE_TYPES);
export const DisclaimerSchema = z.enum(DISCLAIMERS);
export const SseEventNameSchema = z.enum(SSE_EVENTS);

/* ── Errors (api-contract.md §Error shape) ──────────────────────────────── */

export const ErrorResponseSchema = z.object({
  error: z.string(),
  code: ErrorCodeSchema,
  fields: z.record(z.string(), z.string()).optional(),
  requestId: z.string(),
});
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

/* ── Widget config ──────────────────────────────────────────────────────── */

export const WidgetConfigSchema = z.object({
  version: z.number().int().positive(),
  apiVersion: z.literal("v1"),
  brand: z.object({
    primary: z.string(),
    logo: z.string(),
    name: z.string(),
  }),
  placement: z.object({
    position: z.enum(["bottom-right", "bottom-left"]),
    offset: z.object({ x: z.number(), y: z.number() }),
    launcher: z.enum(["bubble", "bar"]),
  }),
  languages: z.array(LangSchema).min(1),
  voice: z.object({ input: z.boolean(), output: z.boolean() }),
  suggestedQuestions: z.record(z.string(), z.array(z.string())),
  journeys: z.array(z.string()),
  disclaimers: z.record(z.string(), z.string()),
  flags: z.record(z.string(), z.boolean()),
});
export type WidgetConfig = z.infer<typeof WidgetConfigSchema>;

/* ── Sessions ───────────────────────────────────────────────────────────── */

export const SessionRequestSchema = z.object({
  lang: RequestedLangSchema.default("auto"),
  pageUrl: z.string().url(),
  consent: z
    .object({
      analytics: z.boolean(),
    })
    .partial()
    .optional(),
});
export type SessionRequest = z.infer<typeof SessionRequestSchema>;

export const SessionResponseSchema = z.object({
  sessionId: z.string().uuid(),
  token: z.string().min(1),
  expiresIn: z.number().int().positive(),
  config: WidgetConfigSchema,
});
export type SessionResponse = z.infer<typeof SessionResponseSchema>;

/* ── Citations & answers ────────────────────────────────────────────────── */

export const CitationSchema = z.object({
  id: z.string(),
  title: z.string(),
  url: z.string().url(),
  snippet: z.string(),
  lastVerified: z.string().datetime(),
  pageType: PageTypeSchema,
});
export type Citation = z.infer<typeof CitationSchema>;

export const SegmentSchema = z.object({
  id: z.string(),
  text: z.string(),
  citations: z.array(z.string()),
});
export type Segment = z.infer<typeof SegmentSchema>;

/** Typed figures from the Fact Registry, safe to render as chips. */
export const FactChipSchema = z.object({
  id: z.string(),
  label: z.string(),
  value: z.string(),
  detail: z.string().optional(),
  sourceId: z.string(),
});
export type FactChip = z.infer<typeof FactChipSchema>;

export const HandoffSchema = z.object({
  kind: HandoffKindSchema,
  label: z.string(),
  url: z.string().url(),
  reason: z.string(),
});
export type Handoff = z.infer<typeof HandoffSchema>;

/* ── Chat request ───────────────────────────────────────────────────────── */

export const ChatRequestSchema = z.object({
  sessionId: z.string().uuid(),
  message: z.string().min(1).max(1000),
  inputMode: InputModeSchema.default("text"),
  /** Answer language preference. "auto" detects from the message. */
  lang: RequestedLangSchema.default("auto"),
  journey: z.string().nullable().optional(),
  clientContext: z
    .object({
      pageUrl: z.string().url(),
      locale: z.string(),
    })
    .partial()
    .optional(),
});
export type ChatRequest = z.infer<typeof ChatRequestSchema>;

/* ── SSE events (api-contract.md §POST /v1/chat) ────────────────────────── */

export const MetaEventSchema = z.object({
  messageId: z.string().uuid(),
  lang: LangSchema,
  intent: IntentSchema,
  indexVersion: z.number().int().nonnegative(),
});
export type MetaEvent = z.infer<typeof MetaEventSchema>;

export const StatusEventSchema = z.object({
  stage: z.enum(["retrieving", "verifying"]),
});
export type StatusEvent = z.infer<typeof StatusEventSchema>;

export const TokenEventSchema = z.object({ text: z.string() });
export type TokenEvent = z.infer<typeof TokenEventSchema>;

export const CitationsEventSchema = z.array(CitationSchema);
export type CitationsEvent = z.infer<typeof CitationsEventSchema>;

export const FollowupsEventSchema = z.array(z.string()).max(8);
export type FollowupsEvent = z.infer<typeof FollowupsEventSchema>;

export const DoneEventSchema = z.object({
  verdict: VerdictSchema,
  confidence: z.number().min(0).max(1),
  disclaimer: DisclaimerSchema,
  latencyMs: z.number().int().nonnegative(),
  /** Verification telemetry. Optional so older clients keep parsing responses. */
  verification: z
    .object({
      citationAccuracy: z.number().min(0).max(1),
      numericFidelity: z.number().min(0).max(1),
      segmentsDropped: z.number().int().nonnegative(),
    })
    .optional(),
  stageMs: z
    .object({
      retrieve: z.number().int().nonnegative(),
      generate: z.number().int().nonnegative(),
      verify: z.number().int().nonnegative(),
      /** Time from request start until the first verified segment was emitted. */
      firstToken: z.number().int().nonnegative().optional(),
    })
    .optional(),
  /**
   * Token and cost accounting for this turn. `costUsd` is null when the model
   * has no configured price; zero is a real value (local model or cache hit).
   */
  usage: z
    .object({
      inputTokens: z.number().int().nonnegative(),
      outputTokens: z.number().int().nonnegative(),
      costUsd: z.number().nonnegative().nullable(),
      tokensFrom: z.enum(["provider", "estimated", "cache", "none"]),
      priceSource: z.enum(["list", "env", "local", "none"]),
    })
    .optional(),
  /** Present only when the model was skipped or gave up and pages were ranked instead. */
  fallback: z
    .object({
      reason: z.enum(["timeout", "upstream", "circuit_open", "quota"]),
      attempts: z.number().int().nonnegative(),
    })
    .optional(),
});
export type DoneEvent = z.infer<typeof DoneEventSchema>;

/** Non-stream fallback payload (`POST /v1/chat?stream=false`). */
export const ChatResultSchema = z.object({
  meta: MetaEventSchema,
  segments: z.array(SegmentSchema),
  facts: z.array(FactChipSchema).default([]),
  citations: z.array(CitationSchema),
  followups: z.array(z.string()),
  handoff: HandoffSchema.nullable(),
  done: DoneEventSchema,
});
export type ChatResult = z.infer<typeof ChatResultSchema>;

/* ── Search ─────────────────────────────────────────────────────────────── */

export const SearchQuerySchema = z.object({
  q: z.string().min(1).max(200),
  lang: RequestedLangSchema.default("auto"),
  limit: z.coerce.number().int().min(1).max(20).default(5),
});
export type SearchQuery = z.infer<typeof SearchQuerySchema>;

export const SearchResultSchema = z.object({
  title: z.string(),
  url: z.string().url(),
  snippet: z.string(),
  score: z.number(),
});
export type SearchResult = z.infer<typeof SearchResultSchema>;

export const SearchResponseSchema = z.object({
  results: z.array(SearchResultSchema),
  indexVersion: z.number().int().nonnegative(),
});
export type SearchResponse = z.infer<typeof SearchResponseSchema>;

/* ── Suggestions, journeys, feedback ────────────────────────────────────── */

export const SuggestionsQuerySchema = z.object({
  prefix: z.string().max(100).default(""),
  lang: RequestedLangSchema.default("auto"),
});
export type SuggestionsQuery = z.infer<typeof SuggestionsQuerySchema>;

export const SuggestionsResponseSchema = z.object({
  items: z.array(z.string()).max(8),
});
export type SuggestionsResponse = z.infer<typeof SuggestionsResponseSchema>;

export const JourneySchema = z.object({
  id: z.string(),
  title: z.string(),
  steps: z.array(
    z.object({
      id: z.string(),
      question: z.string(),
      options: z.array(z.object({ id: z.string(), label: z.string() })),
    }),
  ),
});
export type Journey = z.infer<typeof JourneySchema>;

export const FeedbackRequestSchema = z.object({
  messageId: z.string().uuid(),
  rating: z.union([z.literal(1), z.literal(-1)]),
  reason: FeedbackReasonSchema.optional(),
  comment: z.string().max(1000).default(""),
});
export type FeedbackRequest = z.infer<typeof FeedbackRequestSchema>;

/* ── Health ─────────────────────────────────────────────────────────────── */

export const HealthResponseSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  indexVersion: z.number().int().nonnegative(),
  deps: z.object({
    db: z.enum(["ok", "down"]),
    redis: z.enum(["ok", "down"]),
    llm: z.enum(["ok", "down"]),
  }),
  provider: z.string().optional(),
  modeling: z.string().optional(),
  /** The exact chat model behind the provider, when it has one. */
  model: z.string().optional(),
  /** The embedding model and dimensions the index was built with. */
  embeddingModel: z.string().optional(),
  /** Number of Gemini API keys in the process pool; never the key values. */
  geminiKeys: z.number().int().nonnegative().optional(),
  /** Per-process circuit state for the chat provider. */
  breaker: z
    .object({
      status: z.enum(["closed", "open", "half_open"]),
      failures: z.number().int().nonnegative(),
      retryAfterMs: z.number().int().nonnegative(),
    })
    .optional(),
  corpus: z
    .object({
      version: z.string(),
      pages: z.number().int().nonnegative(),
      chunks: z.number().int().nonnegative(),
      facts: z.number().int().nonnegative(),
    })
    .optional(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
