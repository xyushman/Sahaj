import { createHash } from "node:crypto";
import type {
  ChatProvider,
  EmbeddingProvider,
  GenerationRequest,
  GenerationResult,
  RerankProvider,
  RetrievedChunk,
  SegmentSink,
} from "./types";
import { estimateResultUsage } from "./usage";

/**
 * Deterministic offline providers. They keep the whole stack runnable with no
 * API keys and make tests/CI reproducible.
 *
 * The chat provider is deliberately *extractive*: it quotes the strongest
 * sentences from the retrieved chunks and attaches the matching source id.
 * That makes the mock an honest stand-in for a grounded model — it cannot
 * invent a figure the corpus does not contain.
 */

export class MockChatProvider implements ChatProvider {
  readonly name = "mock";

  async generate(req: GenerationRequest): Promise<GenerationResult> {
    if (req.chunks.length === 0) {
      return { segments: [], followUps: [], confidence: 0.18 };
    }

    const segments = req.lang === "en" ? englishSegments(req) : localizedSegments(req);
    const confidence = Math.min(0.93, 0.76 + req.chunks.length * 0.035);

    return {
      segments,
      followUps: followUpsFor(req),
      confidence,
      usage: estimateResultUsage(req, { segments }),
    };
  }

  /**
   * Streams the same deterministic segments, spaced by MOCK_STREAM_GAP_MS.
   * The gap exists so time-to-first-segment can be measured against total
   * generation time without a hosted key; it is 0 in tests and benchmarks.
   */
  async generateStream(req: GenerationRequest, onSegment: SegmentSink): Promise<GenerationResult> {
    const result = await this.generate(req);
    const gap = streamGapMs();

    for (let index = 0; index < result.segments.length; index += 1) {
      const segment = result.segments[index];
      if (!segment) continue;
      if (gap > 0 && index > 0) await sleep(gap);
      await onSegment(segment, index);
    }

    return result;
  }
}

function streamGapMs(): number {
  const raw = Number(process.env.MOCK_STREAM_GAP_MS ?? "0");
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return Math.min(raw, 5_000);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function englishSegments(req: GenerationRequest): GenerationResult["segments"] {
  const segments: GenerationResult["segments"] = [];
  const seen = new Set<string>();

  const comparison = /\b(compare|comparison|versus|vs|difference|differ)\b/i.test(req.message);
  const budget = Math.max(2, Math.min(req.coverage ?? (comparison ? 3 : 2), req.chunks.length));
  for (const chunk of req.chunks.slice(0, budget)) {
    if (seen.has(chunk.id)) continue;
    const sentences = chunkSentences(chunk);
    if (sentences.length === 0) continue;

    const label = chunk.title;
    const facts = (req.facts ?? []).filter((fact) => factCitation(fact) === chunk.id);
    const factLine = factSentence(facts, req.lang);
    const text =
      segments.length === 0
        ? `${sentences.join(" ")} ${factLine} According to the official source “${label}”, this is the current published position.`
        : `Also relevant: ${sentences.join(" ")} ${factLine} (source: ${label}).`;

    segments.push({ text: clean(text), citations: [chunk.id] });
    seen.add(chunk.id);
  }

  for (const segment of factSegments(req)) {
    if (!seen.has(segment.citations[0] ?? "")) {
      segments.push(segment);
      seen.add(segment.citations[0] ?? "");
    }
  }

  return segments;
}

function localizedSegments(req: GenerationRequest): GenerationResult["segments"] {
  const budget = Math.max(1, Math.min(req.coverage ?? 2, req.chunks.length));
  const chunks = req.chunks.slice(0, budget);
  const segments: GenerationResult["segments"] = [];
  const seen = new Set<string>();
  const summarized = new Set<string>();

  chunks.forEach((chunk, index) => {
    // A page summary is localized but deliberately brief. Quote the source
    // chunk's own sentences alongside it so fees, figures, tenure and
    // exceptions that are not in the summary still reach the reader, with the
    // same chunk id as their citation.
    const pageKey = chunk.title.split(" — ")[0] ?? chunk.title;
    const summary = summarized.has(pageKey)
      ? ""
      : (chunk.localized?.[req.lang] ?? chunk.localized?.hinglish ?? "");
    if (summary) summarized.add(pageKey);

    const quote = chunkSentences(chunk).join(" ");
    const quoteLine = quote
      ? req.lang === "hinglish"
        ? `Official source text: “${quote}”`
        : `आधिकारिक स्रोत पाठ: “${quote}”`
      : "";
    const chunkFacts = (req.facts ?? []).filter((fact) => factCitation(fact) === chunk.id);
    const factLine = factSentence(chunkFacts, req.lang);
    const sourceLine =
      req.lang === "hinglish"
        ? `AU Bank ke official page “${chunk.title}” par yehi details di gayi hain.`
        : `AU बैंक के आधिकारिक पेज “${chunk.title}” पर यही जानकारी दी गई है।`;
    const noteLine =
      index === 0
        ? req.lang === "hinglish"
          ? "Ye general information hai, personalised advice nahi."
          : "यह सामान्य जानकारी है, व्यक्तिगत वित्तीय सलाह नहीं।"
        : "";

    const text = clean(
      [summary, quoteLine, factLine, sourceLine, noteLine].filter(Boolean).join(" "),
    );
    if (text.length === 0) return;

    segments.push({ text, citations: [chunk.id] });
    seen.add(chunk.id);
  });

  // Facts attached to chunks outside the covered set are valid only with their
  // own citation, so they become separate, independently verifiable segments.
  for (const segment of factSegments(req)) {
    if (!seen.has(segment.citations[0] ?? "")) segments.push(segment);
  }

  return segments;
}

function chunkSentences(chunk: RetrievedChunk): string[] {
  const sentences = chunk.text
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 30);

  if (sentences.length === 0) return chunk.text.trim() ? [chunk.text.trim()] : [];
  return sentences;
}

function factSegments(req: GenerationRequest): GenerationResult["segments"] {
  const segments: GenerationResult["segments"] = [];
  const byCitation = new Map<string, string[]>();

  for (const fact of req.facts ?? []) {
    const citation = factCitation(fact);
    if (!citation) continue;
    const group = byCitation.get(citation) ?? [];
    group.push(fact);
    byCitation.set(citation, group);
  }

  for (const [citation, facts] of byCitation) {
    if (segments.some((segment) => segment.citations[0] === citation)) continue;
    const text = factSentence(facts, req.lang);
    if (text) segments.push({ text, citations: [citation] });
    if (segments.length >= 3) break;
  }

  return segments;
}

function factSentence(facts: string[], lang: GenerationRequest["lang"]): string {
  const cleaned = facts.map(stripFactRef).filter(Boolean).slice(0, 6);
  if (cleaned.length === 0) return "";

  if (lang === "hi") return `मुख्य आंकड़े: ${cleaned.join(" · ")}।`;
  if (lang === "hinglish") return `Key figures: ${cleaned.join(" · ")}.`;
  return `Key figures: ${cleaned.join(" · ")}.`;
}

function stripFactRef(fact: string): string {
  return fact.replace(/\s*\[[^\]]+\]\s*$/, "").trim();
}

function factCitation(fact: string): string | undefined {
  return fact.match(/\[([^\]]+)\]\s*$/)?.[1];
}

function followUpsFor(req: GenerationRequest): string[] {
  if (req.lang === "hi") {
    return ["खोया कार्ड कैसे ब्लॉक करें?", "UPI धोखाधड़ी की रिपोर्ट कैसे करें?", "ग्राहक सहायता से कैसे संपर्क करें?"];
  }
  if (req.lang === "hinglish") {
    return [
      "Lost card kaise block karein?",
      "UPI fraud report kaise karein?",
      "Customer support se kaise contact karein?",
    ];
  }
  return [
    "How do I block a lost card?",
    "How do I report UPI fraud?",
    "How do I contact official support?",
  ];
}

function clean(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export class MockEmbeddingProvider implements EmbeddingProvider {
  readonly name = "mock";
  readonly dimensions: number;

  constructor(dimensions = 1024) {
    this.dimensions = dimensions;
  }

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((text) => deterministicVector(text, this.dimensions));
  }
}

export class MockRerankProvider implements RerankProvider {
  readonly name = "mock";

  async rerank(_query: string, chunks: RetrievedChunk[], topN: number): Promise<RetrievedChunk[]> {
    return [...chunks].sort((a, b) => b.score - a.score).slice(0, topN);
  }
}

export class NoopRerankProvider implements RerankProvider {
  readonly name = "none";

  async rerank(_query: string, chunks: RetrievedChunk[], topN: number): Promise<RetrievedChunk[]> {
    return chunks.slice(0, topN);
  }
}

/**
 * Stable hashing vectoriser. Shared words (and character trigrams) land in the
 * same buckets with the same signs, so cosine similarity is meaningful offline
 * and identical across processes. It is not a neural embedding — it is a
 * deterministic, dependency-free lexical embedding used for dev and tests.
 */
const vectorCache = new Map<string, number[]>();
const VECTOR_CACHE_LIMIT = 4000;

export function deterministicVector(text: string, dimensions: number): number[] {
  const key = `${dimensions}:${text}`;
  const cached = vectorCache.get(key);
  if (cached) return cached;

  const vector = new Array<number>(dimensions).fill(0);
  const features = embeddingFeatures(text);

  for (const feature of features) {
    const digest = createHash("sha256").update(feature).digest();
    const index = ((digest[0] ?? 0) * 256 + (digest[1] ?? 0)) % dimensions;
    const sign = (digest[2] ?? 0) % 2 === 0 ? 1 : -1;
    vector[index] = (vector[index] ?? 0) + sign;
  }

  let norm = 0;
  for (const value of vector) norm += value * value;
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < vector.length; i += 1) vector[i] = (vector[i] ?? 0) / norm;

  if (vectorCache.size >= VECTOR_CACHE_LIMIT) {
    const oldest = vectorCache.keys().next().value;
    if (oldest) vectorCache.delete(oldest);
  }
  vectorCache.set(key, vector);
  return vector;
}

function embeddingFeatures(text: string): string[] {
  const normalized = text.toLowerCase().normalize("NFKD");
  const words = normalized.match(/[\p{L}\p{N}]+/gu) ?? [];
  const features: string[] = [];

  for (const word of words) {
    features.push(`w:${word}`);
    if (word.length > 4) features.push(`s:${word.slice(0, 4)}`);
    if (word.length > 6) {
      for (let i = 0; i < word.length - 2; i += 1) {
        features.push(`g:${word.slice(i, i + 3)}`);
      }
    }
  }

  for (let i = 0; i < words.length - 1; i += 1) {
    features.push(`b:${words[i]}_${words[i + 1]}`);
  }

  return features;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const length = Math.min(a.length, b.length);
  let dot = 0;
  for (let i = 0; i < length; i += 1) dot += (a[i] ?? 0) * (b[i] ?? 0);
  return dot;
}
