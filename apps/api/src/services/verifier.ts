import { randomUUID } from "node:crypto";
import type { Citation, Lang, Segment } from "@sahaj/types";
import type { GeneratedSegment, GenerationResult, RetrievedChunk } from "@sahaj/ai";
import type { CorpusFact } from "@sahaj/corpus";
import { contentTokens } from "./normalize";

export type VerifyIssueKind =
  | "missing_citation"
  | "unknown_citation"
  | "unsupported_number"
  | "low_support"
  | "low_confidence";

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

/**
 * L6 verifier. It is intentionally pessimistic:
 *  - every surviving segment cites a chunk that was actually retrieved;
 *  - every number in the text must exist in a cited chunk or in a typed fact;
 *  - a sentence with an unsupported number is removed, not "softened";
 *  - if too little survives, the caller shows cannot_find instead of guessing.
 */
export function verifyAnswer(input: VerifyInput): VerifiedAnswer {
  const chunkById = new Map(input.chunks.map((chunk) => [chunk.id, chunk]));
  const factByChunk = new Map<string, CorpusFact[]>();
  for (const fact of input.facts) {
    const list = factByChunk.get(fact.chunkId) ?? [];
    list.push(fact);
    factByChunk.set(fact.chunkId, list);
  }

  const issues: VerifyIssue[] = [];
  const surviving: Array<{ text: string; citationIds: string[] }> = [];
  let totalCitations = 0;
  let validCitations = 0;
  let numericClaims = 0;
  let supportedClaims = 0;
  let segmentsDropped = 0;

  input.generated.segments.forEach((segment, index) => {
    const rawCitationIds = segment.citations.filter(Boolean);
    totalCitations += rawCitationIds.length;
    const citationIds = [...new Set(rawCitationIds)].filter((id) => chunkById.has(id));
    validCitations += citationIds.length;

    if (rawCitationIds.some((id) => !chunkById.has(id))) {
      issues.push({
        kind: "unknown_citation",
        segmentIndex: index,
        detail: `Dropped citation ids not present in the retrieval set: ${rawCitationIds
          .filter((id) => !chunkById.has(id))
          .join(", ")}`,
      });
    }

    if (citationIds.length === 0) {
      segmentsDropped += 1;
      issues.push({
        kind: "missing_citation",
        segmentIndex: index,
        detail: "Segment had no valid citation and was removed.",
      });
      return;
    }

    const citedChunks = citationIds
      .map((id) => chunkById.get(id))
      .filter((chunk): chunk is RetrievedChunk => chunk !== undefined);
    const sourceText = citedChunks
      .map((chunk) => `${chunk.text} ${chunk.localized?.[input.lang] ?? ""}`)
      .join("\n");
    const sourceNumbers = new Set(numericValues(sourceText));
    const citedFacts = citationIds.flatMap((id) => factByChunk.get(id) ?? []);
    for (const fact of citedFacts) {
      if (fact.valueNum !== undefined) sourceNumbers.add(fact.valueNum);
      for (const value of numericValues(fact.value)) sourceNumbers.add(value);
    }

    const checked = verifySegmentText(segment, citedChunks, sourceNumbers, input.lang);
    numericClaims += checked.numericClaims;
    supportedClaims += checked.supportedClaims;

    if (checked.unsupported.length > 0) {
      issues.push({
        kind: "unsupported_number",
        segmentIndex: index,
        detail: `Removed unsupported number(s): ${checked.unsupported.join(", ")}`,
      });
    }

    if (!checked.kept || checked.text.trim().length < 35) {
      segmentsDropped += 1;
      issues.push({
        kind: "low_support",
        segmentIndex: index,
        detail: "No sentence survived numeric verification.",
      });
      return;
    }

    const support =
      input.lang === "en" ? supportScore(checked.text, citedChunks, input.lang) : 1;
    if (input.strict !== false && support < MIN_SUPPORT) {
      segmentsDropped += 1;
      issues.push({
        kind: "low_support",
        segmentIndex: index,
        detail: `Token support ${support.toFixed(2)} below ${MIN_SUPPORT}.`,
      });
      return;
    }

    surviving.push({ text: checked.text.trim(), citationIds });
  });

  const confidence = computeConfidence(input.generated.confidence, surviving, chunksById(input.chunks), input.lang);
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

function verifySegmentText(
  segment: GeneratedSegment,
  citedChunks: RetrievedChunk[],
  sourceNumbers: Set<number>,
  lang: Lang,
): { text: string; kept: boolean; unsupported: string[]; numericClaims: number; supportedClaims: number } {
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
  const pattern = /\d[\d,]*(?:\.\d+)?/g;
  const matches = [...text.matchAll(pattern)];

  for (const match of matches) {
    const raw = match[0];
    const start = match.index ?? 0;
    const after = text.slice(start + raw.length, start + raw.length + 16).toLowerCase();
    let value = Number(raw.replace(/,/g, ""));
    if (!Number.isFinite(value)) continue;

    if (/^\s*(lakh|lac)/.test(after)) value *= 100_000;
    if (/^\s*crore/.test(after)) value *= 10_000_000;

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
