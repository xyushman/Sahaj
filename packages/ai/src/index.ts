import { FlashRankReranker, LexicalReranker } from "./rerank";
import { BedrockChatProvider, BedrockEmbeddingProvider } from "./bedrock";
import { GeminiChatProvider, GeminiEmbeddingProvider, GeminiKeyPool } from "./gemini";
import {
  MockChatProvider,
  MockEmbeddingProvider,
  MockRerankProvider,
  NoopRerankProvider,
} from "./mock";
import {
  MULTILINGUAL_E5,
  OpenAiCompatibleChatProvider,
  OpenAiEmbeddingProvider,
} from "./openai-compatible";
import type {
  AiConfig,
  AiProviders,
  ChatProvider,
  EmbeddingProvider,
  RerankProvider,
} from "./types";

export * from "./types";
export { MULTILINGUAL_E5 } from "./openai-compatible";
export * from "./prompt";
export * from "./pricing";
export * from "./usage";
export * from "./router";
export { GenerationAssembler, parseGenerationText, ssePayloads } from "./stream";
export {
  MockChatProvider,
  MockEmbeddingProvider,
  MockRerankProvider,
  NoopRerankProvider,
  cosineSimilarity,
  deterministicVector,
} from "./mock";
export { GeminiChatProvider, GeminiEmbeddingProvider, GeminiKeyPool } from "./gemini";
export type { GeminiKeyPoolSnapshot } from "./gemini";
export { OpenAiCompatibleChatProvider, OpenAiEmbeddingProvider } from "./openai-compatible";

export function createAiProviders(cfg: AiConfig): AiProviders {
  const geminiKeys = normalizedGeminiKeys(cfg);
  const geminiPool =
    cfg.chatProvider === "gemini" || cfg.embeddingProvider === "gemini"
      ? new GeminiKeyPool(geminiKeys)
      : undefined;
  return {
    chat: createChatProvider(cfg, geminiPool),
    embeddings: createEmbeddingProvider(cfg, geminiPool),
    rerank: createRerankProvider(cfg),
  };
}

function normalizedGeminiKeys(cfg: AiConfig): string[] {
  return [
    ...new Set(
      [cfg.geminiApiKey, ...(cfg.geminiApiKeys ?? [])]
        .map((key) => (key ?? "").trim())
        .filter((key) => key.length > 0),
    ),
  ];
}

function createChatProvider(cfg: AiConfig, geminiPool?: GeminiKeyPool): ChatProvider {
  switch (cfg.chatProvider) {
    case "mock":
      return new MockChatProvider();
    case "gemini":
      return new GeminiChatProvider({
        apiKey: cfg.geminiApiKey ?? "",
        apiKeys: normalizedGeminiKeys(cfg),
        keyPool: geminiPool,
        baseUrl: cfg.geminiBaseUrl,
        chatModel: cfg.geminiChatModel,
        embeddingModel: cfg.geminiEmbeddingModel,
        embeddingDimensions: cfg.embeddingDimensions,
        thinkingLevel: cfg.geminiThinkingLevel,
        thinkingBudget: cfg.geminiThinkingBudget,
        timeoutMs: cfg.chatTimeoutMs,
      });
    case "grok":
      return new OpenAiCompatibleChatProvider({
        label: "grok",
        apiKey: cfg.xaiApiKey ?? "",
        baseUrl: cfg.xaiBaseUrl,
        chatModel: cfg.xaiChatModel,
        embeddingDimensions: cfg.embeddingDimensions,
        timeoutMs: cfg.chatTimeoutMs,
      });
    case "openai":
      return new OpenAiCompatibleChatProvider({
        label: "openai",
        apiKey: cfg.openaiApiKey ?? "",
        baseUrl: cfg.openaiBaseUrl,
        chatModel: cfg.openaiChatModel,
        embeddingModel: cfg.openaiEmbeddingModel,
        embeddingDimensions: cfg.embeddingDimensions,
        timeoutMs: cfg.chatTimeoutMs,
      });
    case "unsloth":
      return new OpenAiCompatibleChatProvider({
        label: "unsloth",
        apiKey: cfg.unslothApiKey || "local",
        baseUrl: cfg.unslothBaseUrl,
        chatModel: cfg.unslothChatModel,
        reasoningEffort: cfg.unslothReasoningEffort,
        maxTokens: cfg.unslothMaxTokens,
        jsonSchema: cfg.unslothJsonSchema,
        embeddingDimensions: cfg.embeddingDimensions,
        timeoutMs: cfg.chatTimeoutMs,
      });
    case "bedrock":
      return new BedrockChatProvider();
  }
}

function createEmbeddingProvider(cfg: AiConfig, geminiPool?: GeminiKeyPool): EmbeddingProvider {
  switch (cfg.embeddingProvider) {
    case "mock":
      return new MockEmbeddingProvider(cfg.embeddingDimensions);
    case "gemini":
      return new GeminiEmbeddingProvider({
        apiKey: cfg.geminiApiKey ?? "",
        apiKeys: normalizedGeminiKeys(cfg),
        keyPool: geminiPool,
        baseUrl: cfg.geminiBaseUrl,
        chatModel: cfg.geminiChatModel,
        embeddingModel: cfg.geminiEmbeddingModel,
        embeddingDimensions: cfg.embeddingDimensions,
        timeoutMs: cfg.embeddingTimeoutMs,
      });
    case "openai":
    case "e5": {
      const localE5 = cfg.embeddingProvider === "e5";
      return new OpenAiEmbeddingProvider({
        label: cfg.embeddingProvider,
        apiKey: localE5 ? "local" : (cfg.openaiApiKey ?? ""),
        baseUrl: localE5 ? (cfg.e5BaseUrl ?? "http://127.0.0.1:8096/v1") : cfg.openaiBaseUrl,
        chatModel: cfg.openaiChatModel,
        embeddingModel: localE5 ? MULTILINGUAL_E5 : cfg.openaiEmbeddingModel,
        embeddingDimensions: cfg.embeddingDimensions,
        timeoutMs: cfg.embeddingTimeoutMs,
      });
    }
    case "bedrock":
      return new BedrockEmbeddingProvider();
  }
}

function createRerankProvider(cfg: AiConfig): RerankProvider {
  switch (cfg.rerankProvider) {
    case "flashrank":
      return new FlashRankReranker(
        cfg.flashrankUrl ?? "http://127.0.0.1:8095/rerank",
        cfg.flashrankTimeoutMs,
      );
    case "lexical":
      return new LexicalReranker();
    case "mock":
      return new MockRerankProvider();
    case "none":
    case "bedrock":
      return new NoopRerankProvider();
  }
}
