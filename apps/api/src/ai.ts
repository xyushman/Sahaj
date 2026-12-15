import {
  MULTILINGUAL_E5,
  MockChatProvider,
  MockEmbeddingProvider,
  NoopRerankProvider,
  createAiProviders,
} from "@sahaj/ai";
import type { AiConfig } from "@sahaj/ai";
import { aiConfig } from "./config";

function hasKeyForChat(config: AiConfig): boolean {
  switch (config.chatProvider) {
    case "gemini":
      return Boolean(config.geminiApiKey);
    case "grok":
      return Boolean(config.xaiApiKey);
    case "openai":
      return Boolean(config.openaiApiKey);
    case "unsloth":
      return true;
    case "bedrock":
      return true;
    case "mock":
      return true;
  }
}

function hasKeyForEmbeddings(config: AiConfig): boolean {
  switch (config.embeddingProvider) {
    case "gemini":
      return Boolean(config.geminiApiKey);
    case "openai":
      return Boolean(config.openaiApiKey);
    case "bedrock":
      return true;
    case "mock":
      return true;
  }
}

/**
 * Fail safe: if a real provider is selected without its key, log loudly and use
 * the deterministic mock so local dev never white-screens. Production should
 * treat this as a misconfiguration at deploy time.
 */
function resolveConfig(): AiConfig {
  const config = { ...aiConfig };

  if (!hasKeyForChat(config)) {
    console.warn(`[ai] CHAT_PROVIDER=${config.chatProvider} has no API key; falling back to mock.`);
    config.chatProvider = "mock";
  }

  if (!hasKeyForEmbeddings(config)) {
    console.warn(
      `[ai] EMBEDDING_PROVIDER=${config.embeddingProvider} has no API key; falling back to mock.`,
    );
    config.embeddingProvider = "mock";
  }

  return config;
}

const resolved = resolveConfig();
export const ai = createAiProviders(resolved);
export const embeddingModelId = [
  ai.embeddings.name,
  resolved.embeddingProvider === "gemini" ? resolved.geminiEmbeddingModel : "",
  resolved.embeddingProvider === "openai" ? resolved.openaiEmbeddingModel : "",
  ai.embeddings.dimensions,
]
  .filter(Boolean)
  .join(":");

export const usesMultilingualE5 =
  ai.embeddings.name === "openai" && resolved.openaiEmbeddingModel === MULTILINGUAL_E5;
export const curatedEmbeddingModelId = usesMultilingualE5 ? embeddingModelId : ai.embeddings.name;

/** The model the chat adapter will actually call, for pricing and health. */
export const chatModelId =
  resolved.chatProvider === "gemini"
    ? resolved.geminiChatModel
    : resolved.chatProvider === "grok"
      ? resolved.xaiChatModel
      : resolved.chatProvider === "openai"
        ? resolved.openaiChatModel
        : resolved.chatProvider === "unsloth"
          ? resolved.unslothChatModel
          : resolved.chatProvider;

export { MockChatProvider, MockEmbeddingProvider, NoopRerankProvider };
