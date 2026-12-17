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

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DEFAULT_DAILY_COOLDOWN_MS = 30 * MINUTE_MS;
const DEFAULT_PER_MINUTE_COOLDOWN_MS = 30_000;
const DEFAULT_RATE_LIMIT_COOLDOWN_MS = MINUTE_MS;
const INVALID_KEY_COOLDOWN_MS = 24 * HOUR_MS;

interface GeminiConfig {
  apiKey?: string;
  /** Full key list; rotated round-robin with `apiKey` when both are set. */
  apiKeys?: string[];
  /** Shared by chat and embeddings when built through `createAiProviders`. */
  keyPool?: GeminiKeyPool;
  baseUrl?: string;
  chatModel: string;
  embeddingModel: string;
  embeddingDimensions: number;
  thinkingLevel?: "low" | "high";
  thinkingBudget?: number;
  timeoutMs: number;
}

export interface GeminiKeyLease {
  readonly key: string;
  readonly index: number;
}

interface GeminiKeyFailure {
  readonly status: number;
  readonly detail: string;
}

export interface GeminiKeyPoolSnapshot {
  total: number;
  ready: number;
  cooldowns: Array<{ index: number; readyInMs: number }>;
  lastFailure: { status: number; detail: string } | null;
  /** Latest provider error, including non-rotated failures that do not bench a key. */
  lastError: { status: number | null; detail: string } | null;
}

function normalizeGeminiKeys(keys: Array<string | undefined>): string[] {
  return [...new Set(keys.map((key) => (key ?? "").trim()).filter((key) => key.length > 0))];
}

/**
 * Round-robin key pool shared by one process's Gemini chat + embedding calls.
 *
 * A key that hits a per-minute limit is benched until its `retryDelay`; a
 * daily-quota key is benched until the quoted reset so the rest keep serving.
 * Cooldowns are process-local: the API and any crawler child observe their own
 * key failures and each skips benched keys independently.
 */
export class GeminiKeyPool {
  private readonly entries: Array<{ key: string; cooldownUntil: number }>;
  private cursor = 0;
  private lastFailure: GeminiKeyFailure | null = null;
  private lastError: { status: number | null; detail: string } | null = null;

  constructor(keys: Array<string | undefined>) {
    this.entries = normalizeGeminiKeys(keys).map((key) => ({ key, cooldownUntil: 0 }));
  }

  get size(): number {
    return this.entries.length;
  }

  readyCount(now = Date.now()): number {
    return this.entries.filter((entry) => entry.cooldownUntil <= now).length;
  }

  /** Admin diagnostics: counts, remaining cooldowns and last error; never keys. */
  snapshot(now = Date.now()): GeminiKeyPoolSnapshot {
    return {
      total: this.entries.length,
      ready: this.readyCount(now),
      cooldowns: this.entries
        .map((entry, index) => ({
          index,
          readyInMs: Math.max(0, entry.cooldownUntil - now),
        }))
        .filter((entry) => entry.readyInMs > 0),
      lastFailure: this.lastFailure ? { ...this.lastFailure } : null,
      lastError: this.lastError ? { ...this.lastError } : null,
    };
  }

  recordError(failure: { status: number | null; detail: string }): void {
    this.lastError = { status: failure.status, detail: failure.detail };
  }

  /** Next usable key in round-robin order, or null when every key is benched. */
  next(now = Date.now()): GeminiKeyLease | null {
    const total = this.entries.length;
    for (let step = 0; step < total; step += 1) {
      const index = (this.cursor + step) % total;
      const entry = this.entries[index];
      if (entry && entry.cooldownUntil <= now) {
        this.cursor = (index + 1) % total;
        return { key: entry.key, index };
      }
    }
    return null;
  }

  /** Bench one key after a key-specific failure and remember what Google said. */
  bench(index: number, now: number, cooldownMs: number, failure: GeminiKeyFailure): void {
    const entry = this.entries[index];
    if (entry) entry.cooldownUntil = Math.max(entry.cooldownUntil, now + cooldownMs);
    this.lastFailure = { status: failure.status, detail: failure.detail };
    this.lastError = { status: failure.status, detail: failure.detail };
  }

  /** Error surfaced when no key is ready. Keeps the last 429 detail for callers. */
  failureError(label: "Gemini chat" | "Gemini embeddings", now = Date.now()): AiProviderError {
    if (!this.lastFailure) {
      return new AiProviderError(
        this.entries.length === 0
          ? "GEMINI_API_KEY is not configured"
          : "Gemini API keys are cooling down; retry shortly",
      );
    }
    let detail = this.lastFailure.detail;
    const wait = this.nextReadyMs(now);
    if (wait !== null) {
      // Round up: reporting a floored second makes callers wake before the
      // cooldown ends and burn another attempt on an all-benched pool.
      detail = withRetryDelay(detail, Math.max(1, Math.ceil(wait / 1000)));
    }
    const note =
      this.entries.length > 1
        ? ` [gemini keys ${this.readyCount(now)}/${this.entries.length} ready]`
        : "";
    return new AiProviderError(`${label} failed (${this.lastFailure.status}): ${detail}${note}`);
  }

  private nextReadyMs(now: number): number | null {
    let soonest: number | null = null;
    for (const entry of this.entries) {
      if (entry.cooldownUntil > now && (soonest === null || entry.cooldownUntil < soonest)) {
        soonest = entry.cooldownUntil;
      }
    }
    return soonest === null ? null : soonest - now;
  }
}

function withRetryDelay(detail: string, seconds: number): string {
  const structured = /\bretryDelay=[0-9]+(?:\.[0-9]+)?(?:ms|s)\b/i;
  return structured.test(detail)
    ? detail.replace(structured, `retryDelay=${seconds}s`)
    : `${detail} | retryDelay=${seconds}s`;
}

class GeminiHttpError extends AiProviderError {
  readonly status: number;
  readonly detail: string;

  constructor(label: "Gemini chat" | "Gemini embeddings", status: number, detail: string) {
    super(`${label} failed (${status}): ${detail}`);
    this.name = "AiProviderError";
    this.status = status;
    this.detail = detail;
  }
}

function geminiBase(cfg: GeminiConfig): string {
  return (cfg.baseUrl?.trim() || GEMINI_BASE).replace(/\/+$/, "");
}

/** Tell the Vercel relay which Gemini method to call; direct Google calls omit it. */
function relayHeaders(cfg: GeminiConfig, pathAndQuery: string): Record<string, string> {
  return cfg.baseUrl?.trim() ? { "x-sahaj-gemini-path": pathAndQuery } : {};
}

function poolForConfig(cfg: GeminiConfig): GeminiKeyPool {
  return cfg.keyPool ?? new GeminiKeyPool([...(cfg.apiKeys ?? []), cfg.apiKey]);
}

async function postGemini(
  cfg: GeminiConfig,
  apiKey: string,
  relayPath: string,
  body: unknown,
  stream: boolean,
): Promise<Response> {
  const url = `${geminiBase(cfg)}/${relayPath}`;
  try {
    return await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": apiKey,
        accept: stream ? "text/event-stream" : "application/json",
        ...relayHeaders(cfg, relayPath),
      },
      signal: AbortSignal.timeout(cfg.timeoutMs),
      body: JSON.stringify(body),
    });
  } catch (error) {
    throw transportError(error, cfg.timeoutMs);
  }
}

async function withGeminiKeys<T>(
  pool: GeminiKeyPool,
  label: "Gemini chat" | "Gemini embeddings",
  attempt: (apiKey: string) => Promise<T>,
): Promise<T> {
  if (pool.size === 0) throw new AiProviderError("GEMINI_API_KEY is not configured");
  for (let tried = 0; tried < pool.size; tried += 1) {
    const lease = pool.next();
    if (!lease) break;
    try {
      return await attempt(lease.key);
    } catch (error) {
      if (!(error instanceof GeminiHttpError)) {
        pool.recordError({
          status: null,
          detail: error instanceof Error ? error.message : String(error),
        });
        throw error;
      }
      const cooldownMs = keyCooldownMs(error.status, error.detail);
      if (cooldownMs === null) {
        pool.recordError({ status: error.status, detail: error.detail });
        throw error;
      }
      pool.bench(lease.index, Date.now(), cooldownMs, {
        status: error.status,
        detail: error.detail,
      });
    }
  }
  throw pool.failureError(label);
}

/** Per-minute limits bench briefly; daily quotas bench until their reset hint. */
function keyCooldownMs(status: number, detail: string): number | null {
  if (status === 429) {
    const wait = parseRetryWaitMs(detail);
    if (isDailyQuota(detail)) {
      return wait !== null ? wait + 1_000 : DEFAULT_DAILY_COOLDOWN_MS;
    }
    // A 429 can quote 0s in its structured detail while the prose carries a
    // sub-second wait; always bench for the parsed hint plus a 1s margin.
    if (wait !== null) return Math.max(1_000, wait + 1_000);
    return isPerMinuteLimit(detail)
      ? DEFAULT_PER_MINUTE_COOLDOWN_MS
      : DEFAULT_RATE_LIMIT_COOLDOWN_MS;
  }
  if (status === 401) return INVALID_KEY_COOLDOWN_MS;
  if (status === 403 && /api[_ -]?key|credential|unauthori[sz]ed|permission/i.test(detail)) {
    return INVALID_KEY_COOLDOWN_MS;
  }
  if (
    status === 400 &&
    /API_KEY_INVALID|API key not valid|API key expired|API_KEY_EXPIRED|API_KEY_SERVICE_BLOCKED/i.test(
      detail,
    )
  ) {
    return INVALID_KEY_COOLDOWN_MS;
  }
  return null;
}

function isDailyQuota(detail: string): boolean {
  return /PerDay|per[-_ ]?day|requests per day|per day limit|daily limit|daily quota/i.test(detail);
}

function isPerMinuteLimit(detail: string): boolean {
  return /PerMinute|per[-_ ]?minute|requests per minute|per minute limit/i.test(detail);
}

/**
 * Read Google's retry hint from `retryDelay=11s` or prose such as
 * "Please retry in 22h49m20.123s" (daily quota) / "Please retry in 11.8s".
 * Google's structured `retryDelay` is rounded down to whole seconds while the
 * prose carries the fraction, so take the larger of both hints.
 */
function parseRetryWaitMs(detail: string): number | null {
  const candidates: number[] = [];
  const structured = detail.match(/\bretryDelay=([0-9]+(?:\.[0-9]+)?)(ms|s)\b/i);
  if (structured) {
    const value = Number(structured[1]);
    if (Number.isFinite(value)) {
      candidates.push(Math.ceil(value * (structured[2]?.toLowerCase() === "ms" ? 1 : 1_000)));
    }
  }
  const prose = detail.match(
    /\bretry in\s+((?:\d+(?:\.\d+)?\s*(?:milliseconds?|ms|seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h)\s*)+)/i,
  );
  if (prose?.[1]) {
    const units =
      /(\d+(?:\.\d+)?)\s*(milliseconds?|ms|seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h)(?![a-z])/gi;
    let total = 0;
    let matched = false;
    for (const match of prose[1].matchAll(units)) {
      const value = Number(match[1]);
      if (!Number.isFinite(value)) continue;
      matched = true;
      const unit = (match[2] ?? "s").toLowerCase();
      if (unit.startsWith("ms") || unit.startsWith("milli")) total += value;
      else if (unit.startsWith("h")) total += value * HOUR_MS;
      else if (unit.startsWith("m")) total += value * MINUTE_MS;
      else total += value * 1_000;
    }
    if (matched) candidates.push(Math.ceil(total));
  }
  return candidates.length > 0 ? Math.max(...candidates) : null;
}

/**
 * Gemini chat + embeddings via the REST API (no SDK dependency).
 * Docs: https://ai.google.dev/gemini-api/docs
 */
export class GeminiChatProvider implements ChatProvider {
  readonly name = "gemini";
  private readonly cfg: GeminiConfig;
  private readonly pool: GeminiKeyPool;

  constructor(cfg: GeminiConfig) {
    this.cfg = cfg;
    this.pool = poolForConfig(cfg);
  }

  /** Admin diagnostics for the shared Gemini key pool; never exposes keys. */
  keyPoolSnapshot(now = Date.now()): GeminiKeyPoolSnapshot {
    return this.pool.snapshot(now);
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
    return withGeminiKeys(this.pool, "Gemini chat", (apiKey) =>
      this.callWithKey(apiKey, req, stream, onText),
    );
  }

  private async callWithKey(
    apiKey: string,
    req: GenerationRequest,
    stream: boolean,
    onText?: (chunk: string) => Promise<void>,
  ): Promise<{ text: string; usage?: TokenUsage }> {
    const method = stream ? "streamGenerateContent" : "generateContent";
    // The key travels in a header, never in the URL: query strings land in proxy
    // logs and error reports.
    const relayPath = `models/${encodeURIComponent(this.cfg.chatModel)}:${method}${stream ? "?alt=sse" : ""}`;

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

    const res = await postGemini(this.cfg, apiKey, relayPath, body, stream);
    if (!res.ok) {
      throw new GeminiHttpError("Gemini chat", res.status, await errorDetail(res));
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
  private readonly pool: GeminiKeyPool;

  constructor(cfg: GeminiConfig) {
    this.cfg = cfg;
    this.dimensions = cfg.embeddingDimensions;
    this.pool = poolForConfig(cfg);
  }

  /** Admin diagnostics for the shared Gemini key pool; never exposes keys. */
  keyPoolSnapshot(now = Date.now()): GeminiKeyPoolSnapshot {
    return this.pool.snapshot(now);
  }

  async embed(texts: string[], purpose: "query" | "passage" = "passage"): Promise<number[][]> {
    if (this.pool.size === 0) {
      throw new AiProviderError("GEMINI_API_KEY is not configured");
    }
    if (texts.length === 0) return [];
    return withGeminiKeys(this.pool, "Gemini embeddings", (apiKey) =>
      this.embedWithKey(apiKey, texts, purpose),
    );
  }

  private async embedWithKey(
    apiKey: string,
    texts: string[],
    purpose: "query" | "passage",
  ): Promise<number[][]> {
    const relayPath = `models/${encodeURIComponent(this.cfg.embeddingModel)}:batchEmbedContents`;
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

    const res = await postGemini(this.cfg, apiKey, relayPath, body, false);
    if (!res.ok) {
      throw new GeminiHttpError("Gemini embeddings", res.status, await errorDetail(res));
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
