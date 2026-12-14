import type {
  GeneratedHandoff,
  GeneratedSegment,
  GenerationRequest,
  GenerationResult,
} from "./types";

/**
 * Incremental reader for model output.
 *
 * The grounded-answer contract is newline-delimited JSON: one object per answer
 * segment, then a final object with follow-ups and confidence. NDJSON is what
 * lets the API verify and display a segment while the model is still writing the
 * next one, and it survives single-token transport framing from any provider.
 *
 * A model that ignores the contract and returns one JSON document is still
 * accepted: the assembler falls back to parsing the whole buffer at the end, so
 * a stricter model degrades to non-streaming rather than failing.
 */

const HANDOFF_KINDS = new Set(["secure_channel", "human", "official_page"]);

export class GenerationAssembler {
  private raw = "";
  private pending = "";
  private readonly segments: GeneratedSegment[] = [];
  private readonly known: Set<string>;
  private followUps: string[] = [];
  private confidence: number | null = null;
  private handoff: GeneratedHandoff | undefined;

  constructor(req: GenerationRequest) {
    this.known = new Set(req.chunks.map((chunk) => chunk.id));
  }

  /** Feed raw model output. Returns segments completed by this chunk, in order. */
  push(chunk: string): GeneratedSegment[] {
    if (!chunk) return [];
    this.raw += chunk;
    this.pending += chunk;

    const completed: GeneratedSegment[] = [];
    let newline = this.pending.indexOf("\n");
    while (newline !== -1) {
      const line = this.pending.slice(0, newline);
      this.pending = this.pending.slice(newline + 1);
      const segment = this.absorb(line);
      if (segment) completed.push(segment);
      newline = this.pending.indexOf("\n");
    }
    return completed;
  }

  /** Flush the tail and return the assembled result. */
  finish(): GenerationResult {
    if (this.pending.trim().length > 0) {
      this.absorb(this.pending);
      this.pending = "";
    }

    if (this.segments.length === 0 && this.followUps.length === 0) {
      this.absorbDocument(this.raw);
    }

    return {
      segments: [...this.segments],
      followUps: this.followUps.slice(0, 4),
      confidence:
        this.confidence ??
        (this.segments.length > 0 ? 0.5 : 0),
      ...(this.handoff ? { handoff: this.handoff } : {}),
    };
  }

  private absorb(line: string): GeneratedSegment | null {
    let text = line.trim();
    if (!text) return null;
    text = text.replace(/^```[a-z]*\s*/i, "").replace(/```$/, "").replace(/,\s*$/, "");
    if (!text || text === "{" || text === "}" || text === "[" || text === "]") return null;

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return null;
    }
    return this.absorbObject(parsed);
  }

  private absorbDocument(raw: string): void {
    const cleaned = raw
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "");
    if (!cleaned) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      return;
    }
    this.absorbObject(parsed);
  }

  private absorbObject(value: unknown): GeneratedSegment | null {
    if (typeof value !== "object" || value === null) return null;
    const record = value as Record<string, unknown>;

    if (Array.isArray(record.segments)) {
      let last: GeneratedSegment | null = null;
      for (const entry of record.segments) last = this.absorbObject(entry) ?? last;
      this.absorbMeta(record);
      return last;
    }

    if (typeof record.text === "string" && Array.isArray(record.citations)) {
      const citations = [...new Set(record.citations.filter((id): id is string => typeof id === "string"))]
        .filter((id) => this.known.has(id));
      const text = record.text.trim();
      if (text.length === 0 || citations.length === 0) return null;
      const segment: GeneratedSegment = { text, citations };
      this.segments.push(segment);
      this.absorbMeta(record);
      return segment;
    }

    this.absorbMeta(record);
    return null;
  }

  private absorbMeta(record: Record<string, unknown>): void {
    if (Array.isArray(record.followUps)) {
      const items = record.followUps.filter(
        (item): item is string => typeof item === "string" && item.trim().length > 0,
      );
      if (items.length > 0) this.followUps = items;
    }

    if (typeof record.confidence === "number" && record.confidence >= 0 && record.confidence <= 1) {
      this.confidence = record.confidence;
    }

    const handoff = record.handoff;
    if (typeof handoff === "object" && handoff !== null) {
      const entry = handoff as Record<string, unknown>;
      if (
        typeof entry.kind === "string" &&
        HANDOFF_KINDS.has(entry.kind) &&
        typeof entry.label === "string" &&
        typeof entry.url === "string" &&
        typeof entry.reason === "string"
      ) {
        this.handoff = {
          kind: entry.kind as GeneratedHandoff["kind"],
          label: entry.label,
          url: entry.url,
          reason: entry.reason,
        };
      }
    }
  }
}

/** Parse a complete response (streaming or not) into a generation result. */
export function parseGenerationText(text: string, req: GenerationRequest): GenerationResult {
  const assembler = new GenerationAssembler(req);
  assembler.push(text);
  return assembler.finish();
}

/** Yield the `data:` payload of each server-sent event from an HTTP body. */
export async function* ssePayloads(
  body: ReadableStream<Uint8Array> | null,
): AsyncGenerator<string> {
  if (!body) return;
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let index = buffer.indexOf("\n");
      while (index !== -1) {
        const line = buffer.slice(0, index).replace(/\r$/, "");
        buffer = buffer.slice(index + 1);
        if (line.startsWith("data:")) yield line.slice(5).trim();
        index = buffer.indexOf("\n");
      }
    }

    const tail = buffer.trim();
    if (tail.startsWith("data:")) yield tail.slice(5).trim();
  } finally {
    reader.releaseLock();
  }
}

