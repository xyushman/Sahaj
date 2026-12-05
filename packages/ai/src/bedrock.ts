import { AiProviderError } from "./types";
import type { ChatProvider, EmbeddingProvider, GenerationRequest, GenerationResult } from "./types";

/**
 * Bedrock adapter placeholder (Phase 2+).
 * Kept as a named provider so the sandbox can be switched on with env only.
 * Implementation will use @aws-sdk/client-bedrock-runtime (Claude) and
 * @aws-sdk/client-bedrock-agent-runtime (embeddings/rerank).
 */
export class BedrockChatProvider implements ChatProvider {
  readonly name = "bedrock";

  async generate(_req: GenerationRequest): Promise<GenerationResult> {
    throw new AiProviderError(
      "Bedrock chat provider is not implemented yet. Set CHAT_PROVIDER=mock|gemini|grok for now.",
    );
  }
}

export class BedrockEmbeddingProvider implements EmbeddingProvider {
  readonly name = "bedrock";
  readonly dimensions = 1024;

  async embed(_texts: string[]): Promise<number[][]> {
    throw new AiProviderError(
      "Bedrock embedding provider is not implemented yet. Set EMBEDDING_PROVIDER=mock|gemini for now.",
    );
  }
}
