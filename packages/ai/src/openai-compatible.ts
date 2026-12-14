import { AiProviderError } from "./types";
import type {
  ChatProvider,
  EmbeddingProvider,
  GenerationRequest,
  GenerationResult,
  SegmentSink,
} from "./types";
import { GROUNDED_SYSTEM_PROMPT, buildUserPrompt } from "./prompt";
import { GenerationAssembler, parseGenerationText, ssePayloads } from "./stream";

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
    const text = await this.call(req, false);
    return parseGenerationText(typeof text === "string" ? text : "", req);
  }

  async generateStream(req: GenerationRequest, onSegment: SegmentSink): Promise<GenerationResult> {
    const assembler = new GenerationAssembler(req);
    let index = 0;

    await this.call(req, true, async (chunk) => {
      for (const segment of assembler.push(chunk)) {
        await onSegment(segment, index);
        index += 1;
      }
    });

    return assembler.finish();
  }

  private async call(
    req: GenerationRequest,
    stream: boolean,
    onText?: (chunk: string) => Promise<void>,
  ): Promise<string | void> {
    if (!this.cfg.apiKey) {
      throw new AiProviderError(`${this.cfg.label} API key is not configured`);
    }

    const res = await fetch(`${trimSlash(this.cfg.baseUrl)}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: stream ? "text/event-stream" : "application/json",
        authorization: `Bearer ${this.cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: this.cfg.chatModel,
        temperature: 0.2,
        stream,
        // JSON mode forces one document and blocks NDJSON, so only ask for it
        // on the non-streaming path.
        ...(stream ? {} : { response_format: { type: "json_object" } }),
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

    if (!stream) {
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      return json.choices?.[0]?.message?.content ?? "";
    }

    let sawContent = false;
    for await (const payload of ssePayloads(res.body)) {
      if (!payload || payload === "[DONE]") continue;
      let parsed: { choices?: Array<{ delta?: { content?: string } }> };
      try {
        parsed = JSON.parse(payload) as typeof parsed;
      } catch {
        continue;
      }
      const text = parsed.choices?.[0]?.delta?.content ?? "";
      if (text.length === 0) continue;
      sawContent = true;
      await onText?.(text);
    }

    if (!sawContent) {
      throw new AiProviderError(`${this.cfg.label} stream produced no content`);
    }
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
