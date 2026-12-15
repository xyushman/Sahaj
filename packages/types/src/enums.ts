/**
 * Canonical enums for Sahaj.
 * These values are mirrored in `data-model.md` and `api-contract.md`.
 * NEVER redefine these in an app or package — import from @sahaj/types.
 */

export const LANGS = ["en", "hi", "hinglish"] as const;
export type Lang = (typeof LANGS)[number];

/** Language requested by a client; "auto" means detect from the message. */
export const REQUESTED_LANGS = ["auto", "en", "hi", "hinglish"] as const;
export type RequestedLang = (typeof REQUESTED_LANGS)[number];

export const INTENTS = [
  "INFO",
  "COMPARE",
  "ELIGIBILITY",
  "JOURNEY",
  "SECURE_ACTION",
  "HUMAN_HELP",
  "ADVICE",
  "OUT_OF_SCOPE",
  "ABUSE",
] as const;
export type Intent = (typeof INTENTS)[number];

export const VERDICTS = [
  "answered",
  "cannot_find",
  "handoff",
  "refused",
  "search_only",
  "error",
] as const;
export type Verdict = (typeof VERDICTS)[number];

export const ROLES = ["admin", "content_editor", "analyst"] as const;
export type Role = (typeof ROLES)[number];

export const CRAWL_STATUSES = [
  "queued",
  "running",
  "succeeded",
  "failed",
  "partial",
  "rolled_back",
] as const;
export type CrawlStatus = (typeof CRAWL_STATUSES)[number];

export const ERROR_CODES = [
  "BAD_REQUEST",
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "RATE_LIMITED",
  "CONFLICT",
  "UPSTREAM_UNAVAILABLE",
  "INTERNAL",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const FEEDBACK_REASONS = ["wrong", "outdated", "unclear", "other"] as const;
export type FeedbackReason = (typeof FEEDBACK_REASONS)[number];

export const INPUT_MODES = ["text", "voice"] as const;
export type InputMode = (typeof INPUT_MODES)[number];

export const HANDOFF_KINDS = ["secure_channel", "human", "official_page"] as const;
export type HandoffKind = (typeof HANDOFF_KINDS)[number];

export const PAGE_TYPES = ["html", "pdf"] as const;
export type PageType = (typeof PAGE_TYPES)[number];

export const DISCLAIMERS = ["general_info", "none"] as const;
export type Disclaimer = (typeof DISCLAIMERS)[number];

export const SSE_EVENTS = [
  "meta",
  "status",
  "token",
  "segment",
  "facts",
  "citations",
  "followups",
  "handoff",
  "done",
  "error",
] as const;
export type SseEventName = (typeof SSE_EVENTS)[number];
