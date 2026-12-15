import { AiProviderError } from "./types";
import type {
  ChatProvider,
  EmbeddingProvider,
  GenerationRequest,
  GenerationResult,
  SegmentSink,
  TokenUsage,
} from "./types";
import { GROUNDED_JSON_SYSTEM_PROMPT, GROUNDED_SYSTEM_PROMPT, buildUserPrompt } from "./prompt";
import { GenerationAssembler, parseGenerationText, ssePayloads } from "./stream";
import { estimateResultUsage } from "./usage";

export const MULTILINGUAL_E5 = "intfloat/multilingual-e5-small";

interface OpenAiCompatibleConfig {
  label: string;
  apiKey: string;
  baseUrl: string;
  chatModel: string;
  reasoningEffort?: "none" | "low" | "medium" | "high";
  maxTokens?: number;
  jsonSchema?: boolean;
  embeddingModel?: string;
  embeddingDimensions: number;
  timeoutMs: number;
}

/**
 * Works with any OpenAI-compatible /chat/completions endpoint.
 * Used for Grok (xAI), OpenAI, and local Unsloth runtimes.
 */
export class OpenAiCompatibleChatProvider implements ChatProvider {
  readonly name: string;
  private readonly cfg: OpenAiCompatibleConfig;

  constructor(cfg: OpenAiCompatibleConfig) {
    this.cfg = cfg;
    this.name = cfg.label;
  }

  async generate(req: GenerationRequest): Promise<GenerationResult> {
    const { text, usage } = await this.call(req, false);
    const result = parseGenerationText(text, req);
    return { ...result, usage: usage ?? estimateResultUsage(req, result) };
  }

  async generateStream(req: GenerationRequest, onSegment: SegmentSink): Promise<GenerationResult> {
    if (this.cfg.jsonSchema) {
      const result = await this.generate(req);
      for (const [index, segment] of result.segments.entries()) await onSegment(segment, index);
      return result;
    }
    const assembler = new GenerationAssembler(req);
    let index = 0;

    const { usage } = await this.call(req, true, async (chunk) => {
      for (const segment of assembler.push(chunk)) {
        await onSegment(segment, index);
        index += 1;
      }
    });

    const result = assembler.finish();
    return { ...result, usage: usage ?? estimateResultUsage(req, result) };
  }

  private async call(
    req: GenerationRequest,
    stream: boolean,
    onText?: (chunk: string) => Promise<void>,
  ): Promise<{ text: string; usage?: TokenUsage }> {
    if (!this.cfg.apiKey) {
      throw new AiProviderError(`${this.cfg.label} API key is not configured`);
    }

    let res: Response;
    try {
      res = await fetch(`${trimSlash(this.cfg.baseUrl)}/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: stream ? "text/event-stream" : "application/json",
          authorization: `Bearer ${this.cfg.apiKey}`,
        },
        signal: AbortSignal.timeout(this.cfg.timeoutMs),
        body: JSON.stringify({
          model: this.cfg.chatModel,
          temperature: 0.2,
          ...(this.cfg.reasoningEffort ? { reasoning_effort: this.cfg.reasoningEffort } : {}),
          ...(this.cfg.maxTokens ? { max_tokens: this.cfg.maxTokens } : {}),
          stream,
          // Ask the endpoint to report token usage on the final SSE chunk.
          ...(stream ? { stream_options: { include_usage: true } } : {}),
          // JSON mode forces one document and blocks NDJSON, so only ask for it
          // on the non-streaming path.
          ...(stream
            ? {}
            : { response_format: this.cfg.jsonSchema ? groundedFormat(req) : { type: "json_object" } }),
          messages: [
            { role: "system", content: stream ? GROUNDED_SYSTEM_PROMPT : GROUNDED_JSON_SYSTEM_PROMPT },
            { role: "user", content: buildUserPrompt(req) },
          ],
        }),
      });
    } catch (error) {
      throw transportError(error, this.cfg.label, this.cfg.timeoutMs);
    }

    if (!res.ok) {
      throw new AiProviderError(
        `${this.cfg.label} chat failed (${res.status}): ${await safeText(res)}`,
      );
    }

    if (!stream) {
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: OpenAiUsage;
      };
      return {
        text: json.choices?.[0]?.message?.content ?? "",
        usage: readUsage(json.usage),
      };
    }

    let sawContent = false;
    let usage: TokenUsage | undefined;
    try {
      for await (const payload of ssePayloads(res.body)) {
        if (!payload || payload === "[DONE]") continue;
        let parsed: { choices?: Array<{ delta?: { content?: string } }>; usage?: OpenAiUsage };
        try {
          parsed = JSON.parse(payload) as typeof parsed;
        } catch {
          continue;
        }
        usage = readUsage(parsed.usage) ?? usage;
        const text = parsed.choices?.[0]?.delta?.content ?? "";
        if (text.length === 0) continue;
        sawContent = true;
        await onText?.(text);
      }
    } catch (error) {
      throw transportError(error, this.cfg.label, this.cfg.timeoutMs);
    }

    if (!sawContent) {
      throw new AiProviderError(`${this.cfg.label} stream produced no content`);
    }

    return { text: "", usage };
  }
}

function groundedFormat(req: GenerationRequest) {
  return {
    type: "json_schema",
    json_schema: {
      name: "grounded_answer",
      strict: true,
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["segments", "confidence", "followUps"],
        properties: {
          segments: {
            type: "array",
            maxItems: Math.min(4, req.coverage ?? 2),
            items: {
              type: "object",
              additionalProperties: false,
              required: ["text", "citations"],
              properties: {
                text: { type: "string" },
                citations: {
                  type: "array",
                  minItems: 1,
                  maxItems: 2,
                  items: { type: "string", enum: req.chunks.map(({ id }) => id) },
                },
              },
            },
          },
          confidence: { type: "number", minimum: 0, maximum: 1 },
          followUps: { type: "array", maxItems: 2, items: { type: "string" } },
        },
      },
    },
  };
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

  async embed(texts: string[], purpose: "query" | "passage" = "passage"): Promise<number[][]> {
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
      signal: AbortSignal.timeout(this.cfg.timeoutMs),
      body: JSON.stringify({
        model: this.cfg.embeddingModel,
        input: texts,
        dimensions: this.dimensions,
        ...(this.cfg.embeddingModel === MULTILINGUAL_E5 ? { input_type: purpose } : {}),
      }),
    }).catch((error: unknown) => {
      throw transportError(error, this.cfg.label, this.cfg.timeoutMs);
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

function trimSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

interface OpenAiUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
}

function readUsage(usage: OpenAiUsage | undefined): TokenUsage | undefined {
  if (!usage) return undefined;
  const inputTokens = nonNegative(usage.prompt_tokens);
  const outputTokens = nonNegative(usage.completion_tokens);
  if (inputTokens === undefined || outputTokens === undefined) return undefined;
  return { inputTokens, outputTokens, source: "provider" };
}

function nonNegative(value: number | undefined): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.round(value)
    : undefined;
}

function transportError(error: unknown, label: string, timeoutMs: number): AiProviderError {
  if (error instanceof AiProviderError) return error;
  const name = error instanceof Error ? error.name : "";
  if (name === "TimeoutError" || name === "AbortError") {
    return new AiProviderError(`${label} timed out after ${timeoutMs} ms`);
  }
  const detail = error instanceof Error ? error.message : String(error);
  return new AiProviderError(`${label} transport failed: ${detail}`);
}

async function safeText(res: Response): Promise<string> {
  try {
    return (await res.text()).slice(0, 300);
  } catch {
    return "<no body>";
  }
}
