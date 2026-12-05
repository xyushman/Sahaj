import { createHash } from "node:crypto";
import type {
  ChatProvider,
  EmbeddingProvider,
  GenerationRequest,
  GenerationResult,
  RerankProvider,
  RetrievedChunk,
} from "./types";

/**
 * Deterministic offline providers. They keep the whole stack runnable with no
 * API keys and make tests/CI reproducible. They are NOT semantically smart.
 */

export class MockChatProvider implements ChatProvider {
  readonly name = "mock";

  async generate(req: GenerationRequest): Promise<GenerationResult> {
    const primary = req.chunks[0];
    if (!primary) {
      return { segments: [], followUps: [], confidence: 0.18 };
    }

    const citation = primary.id;
    const text = mockAnswerText(req, primary);

    return {
      segments: [{ text, citations: [citation] }],
      followUps: followUpsFor(req.lang),
      confidence: 0.86,
    };
  }
}

function mockAnswerText(req: GenerationRequest, chunk: RetrievedChunk): string {
  const topic = chunk.title;

  switch (req.lang) {
    case "hi":
      return `AU बैंक की वेबसाइट के अनुसार, “${topic}” पेज पर संबंधित जानकारी दी गई है। कृपया दिए गए स्रोत में विवरण देखें — यह सामान्य जानकारी है, व्यक्तिगत वित्तीय सलाह नहीं।`;
    case "hinglish":
      return `AU Bank ki website ke mutabik, “${topic}” page par isse related details di gayi hain. Exact charges ya eligibility ke liye neeche diye source par check karein — ye general information hai, personalised financial advice nahi.`;
    default:
      return `According to the AU Bank website, the “${topic}” page covers this. Check the cited source for the exact terms — this is general information, not personalised financial advice.`;
  }
}

function followUpsFor(lang: GenerationRequest["lang"]): string[] {
  if (lang === "hi") {
    return ["वरिष्ठ नागरिकों के लिए क्या अलग है?", "इसकी तुलना FD से करें"];
  }
  if (lang === "hinglish") {
    return ["Senior citizens ke liye kya alag hai?", "FD se compare karein"];
  }
  return ["What is different for senior citizens?", "Compare this with a fixed deposit"];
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

/** Stable pseudo-embedding derived from SHA-256; same text → same vector. */
export function deterministicVector(text: string, dimensions: number): number[] {
  const out = new Array<number>(dimensions);
  let seed = createHash("sha256").update(text).digest();

  for (let i = 0; i < dimensions; i += 1) {
    const byte = seed[i % seed.length] ?? 0;
    out[i] = byte / 127.5 - 1;
    if ((i + 1) % seed.length === 0) {
      seed = createHash("sha256").update(seed).digest();
    }
  }
  return out;
}
