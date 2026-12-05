import { AiProviderError } from "./types";
import type { ChatProvider, EmbeddingProvider, GenerationRequest, GenerationResult } from "./types";
import { GROUNDED_SYSTEM_PROMPT, buildUserPrompt } from "./prompt";

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";

interface GeminiConfig {
  apiKey: string;
  chatModel: string;
  embeddingModel: string;
  embeddingDimensions: number;
}

/**
 * Gemini chat + embeddings via the REST API (no SDK dependency).
 * Docs: https://ai.google.dev/gemini-api/docs
 */
export class GeminiChatProvider implements ChatProvider {
  readonly name = "gemini";
  private readonly cfg: GeminiConfig;

  constructor(cfg: GeminiConfig) {
    this.cfg = cfg;
  }

  async generate(req: GenerationRequest): Promise<GenerationResult> {
    if (!this.cfg.apiKey) {
      throw new AiProviderError("GEMINI_API_KEY is not configured");
    }

    const url = `${GEMINI_BASE}/models/${encodeURIComponent(this.cfg.chatModel)}:generateContent?key=${encodeURIComponent(this.cfg.apiKey)}`;

    const body = {
      systemInstruction: { parts: [{ text: GROUNDED_SYSTEM_PROMPT }] },
      contents: [{ role: "user", parts: [{ text: buildUserPrompt(req) }] }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: "application/json",
      },
    };

    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      throw new AiProviderError(`Gemini chat failed (${res.status}): ${await safeText(res)}`);
    }

    const json = (await res.json()) as GeminiChatResponse;
    const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    return parseGenerationJson(text, req);
  }
}

export class GeminiEmbeddingProvider implements EmbeddingProvider {
  readonly name = "gemini";
  readonly dimensions: number;
  private readonly cfg: GeminiConfig;

  constructor(cfg: GeminiConfig) {
    this.cfg = cfg;
    this.dimensions = cfg.embeddingDimensions;
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (!this.cfg.apiKey) {
      throw new AiProviderError("GEMINI_API_KEY is not configured");
    }
    if (texts.length === 0) return [];

    const url = `${GEMINI_BASE}/models/${encodeURIComponent(this.cfg.embeddingModel)}:batchEmbedContents?key=${encodeURIComponent(this.cfg.apiKey)}`;

    const body = {
      requests: texts.map((text) => ({
        model: `models/${this.cfg.embeddingModel}`,
        content: { parts: [{ text }] },
        outputDimensionality: this.dimensions,
      })),
    };

    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      throw new AiProviderError(`Gemini embeddings failed (${res.status}): ${await safeText(res)}`);
    }

    const json = (await res.json()) as GeminiEmbeddingResponse;
    return (json.embeddings ?? []).map((e) => e.values ?? []);
  }
}

interface GeminiChatResponse {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
}

interface GeminiEmbeddingResponse {
  embeddings?: Array<{ values?: number[] }>;
}

function parseGenerationJson(text: string, req: GenerationRequest): GenerationResult {
  const cleaned = stripCodeFence(text);
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new AiProviderError("Gemini returned non-JSON output");
  }

  if (!isRecord(parsed) || !Array.isArray(parsed.segments)) {
    throw new AiProviderError("Gemini output did not match the answer schema");
  }

  const segments = parsed.segments
    .filter(isRecord)
    .map((s) => ({
      text: typeof s.text === "string" ? s.text : "",
      citations: Array.isArray(s.citations)
        ? s.citations.filter((c): c is string => typeof c === "string")
        : [],
    }))
    .filter((s) => s.text.length > 0 && s.citations.length > 0);

  const known = new Set(req.chunks.map((c) => c.id));
  const grounded = segments.map((s) => ({
    ...s,
    citations: s.citations.filter((id) => known.has(id)),
  }));

  const valid = grounded.filter((s) => s.citations.length > 0);

  return {
    segments: valid,
    followUps: Array.isArray(parsed.followUps)
      ? parsed.followUps.filter((f): f is string => typeof f === "string").slice(0, 4)
      : [],
    confidence:
      typeof parsed.confidence === "number" && parsed.confidence >= 0 && parsed.confidence <= 1
        ? parsed.confidence
        : valid.length > 0
          ? 0.5
          : 0,
  };
}

function stripCodeFence(text: string): string {
  return text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function safeText(res: Response): Promise<string> {
  try {
    return (await res.text()).slice(0, 300);
  } catch {
    return "<no body>";
  }
}
