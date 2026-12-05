import { AiProviderError } from "./types";
import type { ChatProvider, EmbeddingProvider, GenerationRequest, GenerationResult } from "./types";
import { GROUNDED_SYSTEM_PROMPT, buildUserPrompt } from "./prompt";

interface OpenAiCompatibleConfig {
  label: string;
  apiKey: string;
  baseUrl: string;
  chatModel: string;
  embeddingModel?: string;
  embeddingDimensions: number;
}

/**
 * Works with any OpenAI-compatible /chat/completions endpoint.
 * Used for Grok (xAI) and optional OpenAI fallback.
 */
export class OpenAiCompatibleChatProvider implements ChatProvider {
  readonly name: string;
  private readonly cfg: OpenAiCompatibleConfig;

  constructor(cfg: OpenAiCompatibleConfig) {
    this.cfg = cfg;
    this.name = cfg.label;
  }

  async generate(req: GenerationRequest): Promise<GenerationResult> {
    if (!this.cfg.apiKey) {
      throw new AiProviderError(`${this.cfg.label} API key is not configured`);
    }

    const res = await fetch(`${trimSlash(this.cfg.baseUrl)}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: this.cfg.chatModel,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: GROUNDED_SYSTEM_PROMPT },
          { role: "user", content: buildUserPrompt(req) },
        ],
      }),
    });

    if (!res.ok) {
      throw new AiProviderError(
        `${this.cfg.label} chat failed (${res.status}): ${await safeText(res)}`,
      );
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = json.choices?.[0]?.message?.content ?? "";
    return parseGenerationJson(text, req);
  }
}

export class OpenAiEmbeddingProvider implements EmbeddingProvider {
  readonly name: string;
  readonly dimensions: number;
  private readonly cfg: OpenAiCompatibleConfig;

  constructor(cfg: OpenAiCompatibleConfig) {
    this.cfg = cfg;
    this.name = cfg.label;
    this.dimensions = cfg.embeddingDimensions;
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (!this.cfg.apiKey) {
      throw new AiProviderError(`${this.cfg.label} API key is not configured`);
    }
    if (texts.length === 0) return [];
    if (!this.cfg.embeddingModel) {
      throw new AiProviderError(`${this.cfg.label} does not expose an embeddings API`);
    }

    const res = await fetch(`${trimSlash(this.cfg.baseUrl)}/embeddings`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: this.cfg.embeddingModel,
        input: texts,
        dimensions: this.dimensions,
      }),
    });

    if (!res.ok) {
      throw new AiProviderError(
        `${this.cfg.label} embeddings failed (${res.status}): ${await safeText(res)}`,
      );
    }

    const json = (await res.json()) as { data?: Array<{ embedding?: number[] }> };
    return (json.data ?? []).map((d) => d.embedding ?? []);
  }
}

function parseGenerationJson(text: string, req: GenerationRequest): GenerationResult {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new AiProviderError("LLM returned non-JSON output");
  }

  if (typeof parsed !== "object" || parsed === null) {
    throw new AiProviderError("LLM output was not an object");
  }

  const obj = parsed as {
    segments?: Array<{ text?: unknown; citations?: unknown }>;
    followUps?: unknown;
    confidence?: unknown;
  };

  const known = new Set(req.chunks.map((c) => c.id));
  const segments = (obj.segments ?? [])
    .map((s) => ({
      text: typeof s.text === "string" ? s.text : "",
      citations: Array.isArray(s.citations)
        ? s.citations.filter((c): c is string => typeof c === "string" && known.has(c))
        : [],
    }))
    .filter((s) => s.text.length > 0 && s.citations.length > 0);

  return {
    segments,
    followUps: Array.isArray(obj.followUps)
      ? obj.followUps.filter((f): f is string => typeof f === "string").slice(0, 4)
      : [],
    confidence:
      typeof obj.confidence === "number" && obj.confidence >= 0 && obj.confidence <= 1
        ? obj.confidence
        : segments.length > 0
          ? 0.5
          : 0,
  };
}

function trimSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

async function safeText(res: Response): Promise<string> {
  try {
    return (await res.text()).slice(0, 300);
  } catch {
    return "<no body>";
  }
}
