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
    const text = await this.call(req, false);
    return parseGenerationText(typeof text === "string" ? text : "", req);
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

    await this.call(req, true, consume);
    return assembler.finish();
  }

  private async call(
    req: GenerationRequest,
    stream: boolean,
    onText?: (chunk: string) => Promise<void>,
  ): Promise<string | void> {
    if (!this.cfg.apiKey) {
      throw new AiProviderError("GEMINI_API_KEY is not configured");
    }

    const method = stream ? "streamGenerateContent" : "generateContent";
    const alt = stream ? "&alt=sse" : "";
    const url = `${GEMINI_BASE}/models/${encodeURIComponent(this.cfg.chatModel)}:${method}?key=${encodeURIComponent(this.cfg.apiKey)}${alt}`;

    const body = {
      systemInstruction: { parts: [{ text: GROUNDED_SYSTEM_PROMPT }] },
      contents: [{ role: "user", parts: [{ text: buildUserPrompt(req) }] }],
      generationConfig: {
        temperature: 0.2,
        // NDJSON is not a single JSON document, so the JSON mime type is only
        // requested on the non-streaming path.
        ...(stream ? {} : { responseMimeType: "application/json" }),
      },
    };

    const res = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: stream ? "text/event-stream" : "application/json",
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      throw new AiProviderError(`Gemini chat failed (${res.status}): ${await safeText(res)}`);
    }

    if (!stream) {
      const json = (await res.json()) as GeminiChatResponse;
      return json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    }

    let sawContent = false;
    for await (const payload of ssePayloads(res.body)) {
      if (!payload || payload === "[DONE]") continue;
      let parsed: GeminiStreamChunk;
      try {
        parsed = JSON.parse(payload) as GeminiStreamChunk;
      } catch {
        continue;
      }
      const text = parsed.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
      if (text.length === 0) continue;
      sawContent = true;
      await onText?.(text);
    }

    if (!sawContent) {
      throw new AiProviderError("Gemini stream produced no content");
    }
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

type GeminiStreamChunk = GeminiChatResponse;

interface GeminiEmbeddingResponse {
  embeddings?: Array<{ values?: number[] }>;
}

async function safeText(res: Response): Promise<string> {
  try {
    return (await res.text()).slice(0, 300);
  } catch {
    return "<no body>";
  }
}
