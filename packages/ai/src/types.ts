import type { Lang } from "@sahaj/types";

export interface RetrievedChunk {
  id: string;
  title: string;
  url: string;
  text: string;
  score: number;
  pageType?: "html" | "pdf";
  /** Optional language-specific summary supplied by the corpus layer. */
  localized?: Partial<Record<Lang, string>>;
}

export interface ConversationTurn {
  role: "user" | "assistant";
  content: string;
}

export interface GenerationRequest {
  message: string;
  lang: Lang;
  chunks: RetrievedChunk[];
  /** Facts rendered as "product / attribute: value [chunk_id]". Numbers must come from here. */
  facts?: string[];
  history?: ConversationTurn[];
  /**
   * How many retrieved chunks the answer should cover. Set by the caller when a
   * request asks several things at once, so each part gets its own citation.
   */
  coverage?: number;
  /** Sub-questions when the user asked for more than one thing, in order. */
  parts?: string[];
}

export interface GeneratedSegment {
  text: string;
  citations: string[];
}

export interface GeneratedHandoff {
  kind: "secure_channel" | "human" | "official_page";
  label: string;
  url: string;
  reason: string;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  /** "provider" when the endpoint reported usage, "estimated" otherwise. */
  source: "provider" | "estimated";
}

export interface GenerationResult {
  segments: GeneratedSegment[];
  followUps: string[];
  confidence: number;
  handoff?: GeneratedHandoff;
  /** Token counts for cost accounting, when the caller needs them. */
  usage?: TokenUsage;
}

export interface ChatProvider {
  readonly name: string;
  generate(req: GenerationRequest): Promise<GenerationResult>;
  /**
   * Incremental variant. Calls `onSegment` as soon as each segment is complete
   * so the caller can verify and display it while the model is still writing.
   * Providers without native streaming omit this and callers fall back to
   * `generate`.
   */
  generateStream?(req: GenerationRequest, onSegment: SegmentSink): Promise<GenerationResult>;
}

export type SegmentSink = (segment: GeneratedSegment, index: number) => void | Promise<void>;

export interface EmbeddingProvider {
  readonly name: string;
  readonly dimensions: number;
  embed(texts: string[], purpose?: "query" | "passage"): Promise<number[][]>;
}

export interface RerankProvider {
  readonly name: string;
  rerank(query: string, chunks: RetrievedChunk[], topN: number): Promise<RetrievedChunk[]>;
}

export interface AiProviders {
  chat: ChatProvider;
  embeddings: EmbeddingProvider;
  rerank: RerankProvider;
}

export type ChatProviderName = "mock" | "gemini" | "grok" | "openai" | "bedrock" | "unsloth";
export type EmbeddingProviderName = "mock" | "gemini" | "openai" | "e5" | "bedrock";
export type RerankProviderName = "none" | "bedrock" | "mock" | "lexical" | "flashrank";

export interface AiConfig {
  chatProvider: ChatProviderName;
  embeddingProvider: EmbeddingProviderName;
  rerankProvider: RerankProviderName;
  flashrankUrl?: string;
  flashrankTimeoutMs?: number;
  geminiApiKey?: string;
  /** Full Gemini key list; rotated round-robin with `geminiApiKey` when both are set. */
  geminiApiKeys?: string[];
  /** Override the Gemini API base, e.g. a relay in a supported region. */
  geminiBaseUrl?: string;
  geminiChatModel: string;
  geminiEmbeddingModel: string;
  /** Gemini 3.x thinking level. Unset keeps the provider default, which is slow. */
  geminiThinkingLevel?: "low" | "high";
  /** Gemini 2.5 thinking budget in tokens; 0 disables thinking. */
  geminiThinkingBudget?: number;
  xaiApiKey?: string;
  xaiBaseUrl: string;
  xaiChatModel: string;
  openaiApiKey?: string;
  openaiBaseUrl: string;
  openaiChatModel: string;
  openaiEmbeddingModel: string;
  e5BaseUrl?: string;
  /** Unsloth Desktop / Studio exposes an OpenAI-compatible endpoint on localhost. */
  unslothBaseUrl: string;
  unslothApiKey: string;
  unslothChatModel: string;
  unslothReasoningEffort?: "none" | "low" | "medium" | "high";
  unslothMaxTokens?: number;
  unslothJsonSchema?: boolean;
  embeddingDimensions: number;
  /** Hard deadline for one chat call, including body streaming. */
  chatTimeoutMs: number;
  /** Hard deadline for one embeddings call. */
  embeddingTimeoutMs: number;
}

export class AiProviderError extends Error {
  readonly code = "UPSTREAM_UNAVAILABLE";
  constructor(message: string) {
    super(message);
    this.name = "AiProviderError";
  }
}
