import { AiProviderError } from "./types";
import type {
  ChatProvider,
  EmbeddingProvider,
  GenerationRequest,
  GenerationResult,
  SegmentSink,
  TokenUsage,
} from "./types";
import { GROUNDED_SYSTEM_PROMPT, buildUserPrompt } from "./prompt";
import { GenerationAssembler, parseGenerationText, ssePayloads } from "./stream";
import { estimateResultUsage } from "./usage";

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";

interface GeminiConfig {
  apiKey: string;
  baseUrl?: string;
  chatModel: string;
  embeddingModel: string;
  embeddingDimensions: number;
  thinkingLevel?: "low" | "high";
  thinkingBudget?: number;
  timeoutMs: number;
}

function geminiBase(cfg: GeminiConfig): string {
  return (cfg.baseUrl?.trim() || GEMINI_BASE).replace(/\/+$/, "");
}

/** Tell the Vercel relay which Gemini method to call; direct Google calls omit it. */
function relayHeaders(cfg: GeminiConfig, pathAndQuery: string): Record<string, string> {
  return cfg.baseUrl?.trim() ? { "x-sahaj-gemini-path": pathAndQuery } : {};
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
    const { text, usage } = await this.call(req, false);
    const result = parseGenerationText(text, req);
    return { ...result, usage: usage ?? estimateResultUsage(req, result) };
  }

  async generateStream(req: GenerationRequest, onSegment: SegmentSink): Promise<GenerationResult> {
    const assembler = new GenerationAssembler(req);
    let index = 0;
    const consume = async (chunk: string) => {
      for (const segment of assembler.push(chunk)) {
        await onSegment(segment, index);
        index += 1;
      }
    };

    const { usage } = await this.call(req, true, consume);
    const result = assembler.finish();
    return { ...result, usage: usage ?? estimateResultUsage(req, result) };
  }

  private async call(
    req: GenerationRequest,
    stream: boolean,
    onText?: (chunk: string) => Promise<void>,
  ): Promise<{ text: string; usage?: TokenUsage }> {
    if (!this.cfg.apiKey) {
      throw new AiProviderError("GEMINI_API_KEY is not configured");
    }

    const method = stream ? "streamGenerateContent" : "generateContent";
    // The key travels in a header, never in the URL: query strings land in proxy
    // logs and error reports.
    const relayPath = `models/${encodeURIComponent(this.cfg.chatModel)}:${method}${stream ? "?alt=sse" : ""}`;
    const url = `${geminiBase(this.cfg)}/${relayPath}`;

    // Gemini 3.x thinks before answering by default. Measured live on this key,
    // that put the first streamed token 66 s out; thinkingLevel "low" brings it
    // back under 2 s. Gemini 2.5 uses thinkingBudget instead.
    const thinking = this.cfg.thinkingLevel
      ? { thinkingLevel: this.cfg.thinkingLevel }
      : this.cfg.thinkingBudget !== undefined
        ? { thinkingBudget: this.cfg.thinkingBudget }
        : undefined;

    const body = {
      systemInstruction: { parts: [{ text: GROUNDED_SYSTEM_PROMPT }] },
      contents: [{ role: "user", parts: [{ text: buildUserPrompt(req) }] }],
      generationConfig: {
        temperature: 0.2,
        // NDJSON is not a single JSON document, so the JSON mime type is only
        // requested on the non-streaming path.
        ...(stream ? {} : { responseMimeType: "application/json" }),
        ...(thinking ? { thinkingConfig: thinking } : {}),
      },
    };

    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": this.cfg.apiKey,
          accept: stream ? "text/event-stream" : "application/json",
          ...relayHeaders(this.cfg, relayPath),
        },
        signal: AbortSignal.timeout(this.cfg.timeoutMs),
        body: JSON.stringify(body),
      });
    } catch (error) {
      throw transportError(error, this.cfg.timeoutMs);
    }

    if (!res.ok) {
      throw new AiProviderError(`Gemini chat failed (${res.status}): ${await errorDetail(res)}`);
    }

    if (!stream) {
      const json = (await res.json()) as GeminiChatResponse;
      return {
        text: json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "",
        usage: readUsage(json.usageMetadata),
      };
    }

    let sawContent = false;
    let usage: TokenUsage | undefined;
    try {
      for await (const payload of ssePayloads(res.body)) {
        if (!payload || payload === "[DONE]") continue;
        let parsed: GeminiStreamChunk;
        try {
          parsed = JSON.parse(payload) as GeminiStreamChunk;
        } catch {
          continue;
        }
        usage = readUsage(parsed.usageMetadata) ?? usage;
        const text =
          parsed.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
        if (text.length === 0) continue;
        sawContent = true;
        await onText?.(text);
      }
    } catch (error) {
      throw transportError(error, this.cfg.timeoutMs);
    }

    if (!sawContent) {
      throw new AiProviderError("Gemini stream produced no content");
    }

    return { text: "", usage };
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

  async embed(texts: string[], purpose: "query" | "passage" = "passage"): Promise<number[][]> {
    if (!this.cfg.apiKey) {
      throw new AiProviderError("GEMINI_API_KEY is not configured");
    }
    if (texts.length === 0) return [];

    const relayPath = `models/${encodeURIComponent(this.cfg.embeddingModel)}:batchEmbedContents`;
    const url = `${geminiBase(this.cfg)}/${relayPath}`;

    const body = {
      requests: texts.map((text) => ({
        model: `models/${this.cfg.embeddingModel}`,
        content: { parts: [{ text }] },
        // Asymmetric task types are how Gemini tells a search query from a
        // passage it must be compared against.
        taskType: purpose === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT",
        outputDimensionality: this.dimensions,
      })),
    };

    const res = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": this.cfg.apiKey,
        ...relayHeaders(this.cfg, relayPath),
      },
      signal: AbortSignal.timeout(this.cfg.timeoutMs),
      body: JSON.stringify(body),
    }).catch((error: unknown) => {
      throw transportError(error, this.cfg.timeoutMs);
    });

    if (!res.ok) {
      throw new AiProviderError(
        `Gemini embeddings failed (${res.status}): ${await errorDetail(res)}`,
      );
    }

    const json = (await res.json()) as GeminiEmbeddingResponse;
    return (json.embeddings ?? []).map((e) => e.values ?? []);
  }
}

interface GeminiChatResponse {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  usageMetadata?: GeminiUsageMetadata;
}

type GeminiStreamChunk = GeminiChatResponse;

interface GeminiUsageMetadata {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
}

interface GeminiEmbeddingResponse {
  embeddings?: Array<{ values?: number[] }>;
}

function readUsage(metadata: GeminiUsageMetadata | undefined): TokenUsage | undefined {
  if (!metadata) return undefined;
  const inputTokens = nonNegative(metadata.promptTokenCount);
  const outputTokens = nonNegative(metadata.candidatesTokenCount);
  if (inputTokens === undefined || outputTokens === undefined) return undefined;
  return { inputTokens, outputTokens, source: "provider" };
}

function nonNegative(value: number | undefined): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.round(value)
    : undefined;
}

function transportError(error: unknown, timeoutMs: number): AiProviderError {
  if (error instanceof AiProviderError) return error;
  const name = error instanceof Error ? error.name : "";
  if (name === "TimeoutError" || name === "AbortError") {
    return new AiProviderError(`Gemini timed out after ${timeoutMs} ms`);
  }
  const detail = error instanceof Error ? error.message : String(error);
  return new AiProviderError(`Gemini transport failed: ${detail}`);
}

/**
 * Google's 429 body explains which quota was hit ("requests per minute" vs
 * "requests per day") in the free-text message and in `details[].violations`
 * (`quotaId`), and carries a `retryDelay`. Keep all three in one compact line
 * so callers can tell a short rate limit (retry after delay) from a spent
 * daily quota (fail fast).
 */
async function errorDetail(res: Response): Promise<string> {
  let raw: string;
  try {
    raw = await res.text();
  } catch {
    return "<no body>";
  }
  const flat = raw.replace(/\s+/g, " ").trim();
  try {
    const parsed = JSON.parse(raw) as {
      error?: {
        status?: unknown;
        message?: unknown;
        details?: unknown;
      };
    };
    const err = parsed.error;
    if (!err || typeof err !== "object") return flat.slice(0, 800) || "<no body>";
    const parts: string[] = [];
    if (typeof err.status === "string") parts.push(err.status);
    if (typeof err.message === "string") parts.push(err.message.replace(/\s+/g, " ").trim());
    const quotaIds = new Set<string>();
    let retryDelay: string | undefined;
    if (Array.isArray(err.details)) {
      for (const detail of err.details) {
        if (!detail || typeof detail !== "object") continue;
        const record = detail as Record<string, unknown>;
        if (Array.isArray(record.violations)) {
          for (const violation of record.violations) {
            if (!violation || typeof violation !== "object") continue;
            const quotaId = (violation as Record<string, unknown>).quotaId;
            if (typeof quotaId === "string" && quotaId) quotaIds.add(quotaId);
          }
        }
        if (typeof record.retryDelay === "string" && record.retryDelay) {
          retryDelay = record.retryDelay;
        }
      }
    }
    if (quotaIds.size > 0) parts.push(`quotaId=${[...quotaIds].join(",")}`);
    if (retryDelay) parts.push(`retryDelay=${retryDelay}`);
    return parts.join(" | ").slice(0, 1200) || "<no body>";
  } catch {
    return flat.slice(0, 800) || "<no body>";
  }
}
