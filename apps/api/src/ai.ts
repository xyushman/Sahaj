import {
  GeminiChatProvider,
  MULTILINGUAL_E5,
  MockChatProvider,
  MockEmbeddingProvider,
  NoopRerankProvider,
  createAiProviders,
} from "@sahaj/ai";
import type { AiConfig } from "@sahaj/ai";
import { aiConfig, geminiApiKeys } from "./config";

function hasGeminiKey(config: AiConfig): boolean {
  return (
    Boolean(config.geminiApiKey?.trim()) ||
    (config.geminiApiKeys?.some((key) => key.trim().length > 0) ?? false)
  );
}

function hasKeyForChat(config: AiConfig): boolean {
  switch (config.chatProvider) {
    case "gemini":
      return hasGeminiKey(config);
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
      return hasGeminiKey(config);
    case "openai":
      return Boolean(config.openaiApiKey);
    case "e5":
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
if (resolved.chatProvider === "gemini" || resolved.embeddingProvider === "gemini") {
  if (geminiApiKeys.length > 1) {
    console.info(
      `[ai] Gemini key pool: ${geminiApiKeys.length} keys (round-robin + quota cooldowns).`,
    );
  }
}
export const ai = createAiProviders(resolved);

/** Gemini pool state for admin diagnostics; null for other providers. */
export function geminiPoolSnapshot() {
  return ai.chat instanceof GeminiChatProvider ? ai.chat.keyPoolSnapshot() : null;
}
export const usesMultilingualE5 =
  resolved.embeddingProvider === "e5" ||
  (resolved.embeddingProvider === "openai" && resolved.openaiEmbeddingModel === MULTILINGUAL_E5);

// Both E5 configurations address the same indexed vector space.
export const embeddingModelId = [
  usesMultilingualE5 ? "openai" : ai.embeddings.name,
  resolved.embeddingProvider === "gemini" ? resolved.geminiEmbeddingModel : "",
  usesMultilingualE5
    ? MULTILINGUAL_E5
    : resolved.embeddingProvider === "openai"
      ? resolved.openaiEmbeddingModel
      : "",
  ai.embeddings.dimensions,
]
  .filter(Boolean)
  .join(":");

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
