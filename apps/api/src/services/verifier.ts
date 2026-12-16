import { randomUUID } from "node:crypto";
import type { Citation, Lang, Segment } from "@sahaj/types";
import type { GeneratedSegment, GenerationResult, RetrievedChunk } from "@sahaj/ai";
import type { CorpusFact } from "@sahaj/corpus";
import { contentTokens } from "./normalize";

export type VerifyIssueKind =
  "missing_citation" | "unknown_citation" | "unsupported_number" | "low_support" | "low_confidence";

export interface VerifyIssue {
  kind: VerifyIssueKind;
  segmentIndex: number;
  detail: string;
}

export interface VerifiedAnswer {
  segments: Segment[];
  citations: Citation[];
  confidence: number;
  citationAccuracy: number;
  numericFidelity: number;
  segmentsDropped: number;
  issues: VerifyIssue[];
}

export interface VerifyInput {
  lang: Lang;
  generated: GenerationResult;
  chunks: RetrievedChunk[];
  citations: Map<string, Citation>;
  facts: CorpusFact[];
  strict?: boolean;
}

const MIN_CONFIDENCE = 0.46;
const MIN_SUPPORT = 0.12;

/** Shared, read-only retrieval context for per-segment checks. */
export interface SegmentContext {
  lang: Lang;
  strict: boolean;
  chunkById: Map<string, RetrievedChunk>;
  factByChunk: Map<string, CorpusFact[]>;
}

export interface SegmentOutcome {
  /** False when the verifier removed the segment entirely. */
  kept: boolean;
  /** Text after unsupported sentences were stripped. */
  text: string;
  citationIds: string[];
  issues: VerifyIssue[];
  totalCitations: number;
  validCitations: number;
  numericClaims: number;
  supportedClaims: number;
}

export function createSegmentContext(input: Omit<VerifyInput, "generated">): SegmentContext {
  const factByChunk = new Map<string, CorpusFact[]>();
  for (const fact of input.facts) {
    const list = factByChunk.get(fact.chunkId) ?? [];
    list.push(fact);
    factByChunk.set(fact.chunkId, list);
  }

  return {
    lang: input.lang,
    strict: input.strict !== false,
    chunkById: new Map(input.chunks.map((chunk) => [chunk.id, chunk])),
    factByChunk,
  };
}

/**
 * L6 verifier, per segment. It is intentionally pessimistic:
 *  - every surviving segment cites a chunk that was actually retrieved;
 *  - every number in the text must exist in a cited chunk or in a typed fact;
 *  - a sentence with an unsupported number is removed, not "softened".
 *
 * The streaming path calls this as each segment arrives, so the text a reader
 * sees has already passed the same checks the final answer is held to.
 */
export function checkSegment(
  segment: GeneratedSegment,
  index: number,
  ctx: SegmentContext,
): SegmentOutcome {
  const issues: VerifyIssue[] = [];
  const rawCitationIds = segment.citations.filter(Boolean);
  const citationIds = [...new Set(rawCitationIds)].filter((id) => ctx.chunkById.has(id));

  if (rawCitationIds.some((id) => !ctx.chunkById.has(id))) {
    issues.push({
      kind: "unknown_citation",
      segmentIndex: index,
      detail: `Dropped citation ids not present in the retrieval set: ${rawCitationIds
        .filter((id) => !ctx.chunkById.has(id))
        .join(", ")}`,
    });
  }

  const base: SegmentOutcome = {
    kept: false,
    text: "",
    citationIds,
    issues,
    totalCitations: rawCitationIds.length,
    validCitations: citationIds.length,
    numericClaims: 0,
    supportedClaims: 0,
  };

  if (citationIds.length === 0) {
    issues.push({
      kind: "missing_citation",
      segmentIndex: index,
      detail: "Segment had no valid citation and was removed.",
    });
    return base;
  }

  const citedChunks = citationIds
    .map((id) => ctx.chunkById.get(id))
    .filter((chunk): chunk is RetrievedChunk => chunk !== undefined);
  const sourceText = citedChunks
    .map((chunk) => `${chunk.text} ${chunk.localized?.[ctx.lang] ?? ""}`)
    .join("\n");
  const sourceNumbers = new Set(numericValues(sourceText));
  const citedFacts = citationIds.flatMap((id) => ctx.factByChunk.get(id) ?? []);
  for (const fact of citedFacts) {
    if (fact.valueNum !== undefined) sourceNumbers.add(fact.valueNum);
    for (const value of numericValues(fact.value)) sourceNumbers.add(value);
    if (fact.qualifier) {
      for (const value of numericValues(fact.qualifier)) sourceNumbers.add(value);
    }
  }

  const checked = verifySegmentText(segment, citedChunks, sourceNumbers, ctx.lang);
  base.numericClaims = checked.numericClaims;
  base.supportedClaims = checked.supportedClaims;

  if (checked.unsupported.length > 0) {
    issues.push({
      kind: "unsupported_number",
      segmentIndex: index,
      detail: `Removed unsupported number(s): ${checked.unsupported.join(", ")}`,
    });
  }

  if (!checked.kept || checked.text.trim().length < 35) {
    issues.push({
      kind: "low_support",
      segmentIndex: index,
      detail: "No sentence survived numeric verification.",
    });
    return base;
  }

  const support = ctx.lang === "en" ? supportScore(checked.text, citedChunks, ctx.lang) : 1;
  if (ctx.strict && support < MIN_SUPPORT) {
    issues.push({
      kind: "low_support",
      segmentIndex: index,
      detail: `Token support ${support.toFixed(2)} below ${MIN_SUPPORT}.`,
    });
    return base;
  }

  return { ...base, kept: true, text: checked.text.trim() };
}

export function verifyAnswer(input: VerifyInput): VerifiedAnswer {
  const ctx = createSegmentContext(input);

  const issues: VerifyIssue[] = [];
  const surviving: Array<{ text: string; citationIds: string[] }> = [];
  let totalCitations = 0;
  let validCitations = 0;
  let numericClaims = 0;
  let supportedClaims = 0;
  let segmentsDropped = 0;

  input.generated.segments.forEach((segment, index) => {
    const outcome = checkSegment(segment, index, ctx);
    issues.push(...outcome.issues);
    totalCitations += outcome.totalCitations;
    validCitations += outcome.validCitations;
    numericClaims += outcome.numericClaims;
    supportedClaims += outcome.supportedClaims;

    if (!outcome.kept) {
      segmentsDropped += 1;
      return;
    }
    surviving.push({ text: outcome.text, citationIds: outcome.citationIds });
  });

  const confidence = computeConfidence(
    input.generated.confidence,
    surviving,
    chunksById(input.chunks),
    input.lang,
  );
  if (confidence < MIN_CONFIDENCE && surviving.length > 0) {
    issues.push({
      kind: "low_confidence",
      segmentIndex: 0,
      detail: `Combined confidence ${confidence.toFixed(2)} below ${MIN_CONFIDENCE}.`,
    });
  }

  const finalSegments =
    confidence < MIN_CONFIDENCE
      ? []
      : surviving.map((segment) => ({
          id: randomUUID(),
          text: segment.text,
          citations: segment.citationIds,
        }));

  const citedIds = [...new Set(finalSegments.flatMap((segment) => segment.citations))];
  const citations = citedIds
    .map((id) => input.citations.get(id))
    .filter((citation): citation is Citation => citation !== undefined);

  return {
    segments: finalSegments,
    citations,
    confidence: round(confidence),
    citationAccuracy: totalCitations === 0 ? 0 : round(validCitations / totalCitations),
    numericFidelity: numericClaims === 0 ? 1 : round(supportedClaims / numericClaims),
    segmentsDropped,
    issues,
  };
}

/** Confidence floor used by the final answer, exported for streaming callers. */
export const VERIFIER_MIN_CONFIDENCE = MIN_CONFIDENCE;

function verifySegmentText(
  segment: GeneratedSegment,
  citedChunks: RetrievedChunk[],
  sourceNumbers: Set<number>,
  lang: Lang,
): {
  text: string;
  kept: boolean;
  unsupported: string[];
  numericClaims: number;
  supportedClaims: number;
} {
  const sentences = segment.text
    .split(/(?<=[.!?।])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);

  const keptSentences: string[] = [];
  const unsupported: string[] = [];
  let numericClaims = 0;
  let supportedClaims = 0;

  for (const sentence of sentences) {
    const claims = numericValues(sentence);
    numericClaims += claims.length;

    const bad = claims.filter((value) => !sourceNumbers.has(value));
    if (bad.length > 0) {
      for (const value of bad) unsupported.push(formatNumber(value));
      continue;
    }
    if (claims.length > 0) supportedClaims += claims.length;
    keptSentences.push(sentence);
  }

  // Language-specific summary sentences can be short. Keep a single short
  // sentence only when it contains no unsupported claim.
  if (keptSentences.length === 0 && unsupported.length === 0) {
    keptSentences.push(segment.text.trim());
  }

  return {
    text: keptSentences.join(" "),
    kept: keptSentences.length > 0,
    unsupported: [...new Set(unsupported)],
    numericClaims,
    supportedClaims,
  };
}

function supportScore(text: string, citedChunks: RetrievedChunk[], lang: Lang): number {
  const answerTokens = new Set(contentTokens(text));
  if (answerTokens.size === 0) return 1;
  const sourceTokens = new Set(
    contentTokens(
      citedChunks.map((chunk) => `${chunk.text} ${chunk.localized?.[lang] ?? ""}`).join(" "),
    ),
  );
  let hits = 0;
  for (const token of answerTokens) if (sourceTokens.has(token)) hits += 1;
  return hits / answerTokens.size;
}

function computeConfidence(
  providerConfidence: number,
  segments: Array<{ text: string; citationIds: string[] }>,
  chunks: Map<string, RetrievedChunk>,
  lang: Lang,
): number {
  if (segments.length === 0) return 0;

  // Lexical overlap is only meaningful for English source text. For Hindi and
  // Hinglish the answer is intentionally a translation, so numeric fidelity
  // and citation presence carry the verification instead.
  const overlaps =
    lang === "en"
      ? segments.map((segment) =>
          supportScore(
            segment.text,
            segment.citationIds
              .map((id) => chunks.get(id))
              .filter((chunk): chunk is RetrievedChunk => chunk !== undefined),
            lang,
          ),
        )
      : [0.65];
  const meanOverlap = overlaps.reduce((sum, value) => sum + value, 0) / overlaps.length;
  const provider = clamp(providerConfidence);
  return clamp(provider * 0.68 + meanOverlap * 0.32);
}

function chunksById(chunks: RetrievedChunk[]): Map<string, RetrievedChunk> {
  return new Map(chunks.map((chunk) => [chunk.id, chunk]));
}

/** Extract numeric claims and normalise Indian formatting to plain numbers. */
export function numericValues(text: string): number[] {
  const values: number[] = [];
  // Gemini may render the source's "₹5 lakh" as "₹5 लाख" or with Devanagari
  // digits. Both denote the same amount, so fold the script before comparing
  // against the cited chunk instead of dropping a correct localized sentence.
  const normalized = text.replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x0966));
  const pattern = /\d[\d,]*(?:\.\d+)?/g;
  const matches = [...normalized.matchAll(pattern)];

  for (const match of matches) {
    const raw = match[0];
    const start = match.index ?? 0;
    const after = normalized.slice(start + raw.length, start + raw.length + 20).toLowerCase();
    let value = Number(raw.replace(/,/g, ""));
    if (!Number.isFinite(value)) continue;

    if (/^\s*(?:k\b|thousand\b|हजार)/.test(after)) value *= 1_000;
    if (/^\s*(?:lakhs?|lacs?|लाख)/.test(after)) value *= 100_000;
    if (/^\s*(?:crores?|cr\b|करोड़|करोड)/.test(after)) value *= 10_000_000;

    // Ignore calendar years in the future that appear as "2026" without a
    // unit? No: if a generated answer invents a date, that must fail. Keep it.
    values.push(roundNumber(value));
  }

  return values;
}

function roundNumber(value: number): number {
  return Math.round(value * 100) / 100;
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-IN").format(value);
}

function clamp(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
