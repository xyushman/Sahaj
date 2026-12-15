import { describe, expect, it } from "vitest";
import {
  MockChatProvider,
  MockEmbeddingProvider,
  createAiProviders,
  deterministicVector,
} from "../src";
import type { AiConfig } from "../src";

const config: AiConfig = {
  chatProvider: "mock",
  embeddingProvider: "mock",
  rerankProvider: "mock",
  geminiChatModel: "gemini-2.0-flash",
  geminiEmbeddingModel: "gemini-embedding-001",
  xaiBaseUrl: "https://api.x.ai/v1",
  xaiChatModel: "grok-3-mini",
  openaiBaseUrl: "https://api.openai.com/v1",
  openaiChatModel: "gpt-4o-mini",
  openaiEmbeddingModel: "text-embedding-3-small",
  unslothBaseUrl: "http://127.0.0.1:8888/v1",
  unslothApiKey: "local",
  unslothChatModel: "local-model",
  embeddingDimensions: 1024,
  chatTimeoutMs: 12_000,
  embeddingTimeoutMs: 8_000,
};

describe("mock AI providers", () => {
  it("creates a mock chat + embedding provider from config", () => {
    const ai = createAiProviders(config);
    expect(ai.chat.name).toBe("mock");
    expect(ai.embeddings.dimensions).toBe(1024);
  });

  it("embeds deterministically at the requested dimension", async () => {
    const provider = new MockEmbeddingProvider(1024);
    const [a, b] = await provider.embed(["savings account", "savings account"]);
    expect(a).toHaveLength(1024);
    expect(a).toEqual(b);
    expect(a).toEqual(deterministicVector("savings account", 1024));
  });

  it("answers in the requested language and always cites a chunk", async () => {
    const provider = new MockChatProvider();
    const result = await provider.generate({
      message: "fd pe interest kitna milega senior citizen ko",
      lang: "hinglish",
      chunks: [
        {
          id: "c1",
          title: "Fixed Deposit — Interest Rates",
          url: "https://www.au.bank.in/fixed-deposit",
          text: "Published rates by tenure.",
          score: 0.9,
        },
      ],
    });

    expect(result.segments).toHaveLength(1);
    expect(result.segments[0]?.citations).toEqual(["c1"]);
    expect(result.segments[0]?.text).toContain("AU Bank");
    expect(result.segments[0]?.text).toContain("general information");
  });

  it("returns low confidence when there is no supporting chunk", async () => {
    const provider = new MockChatProvider();
    const result = await provider.generate({
      message: "what is my account balance",
      lang: "en",
      chunks: [],
    });
    expect(result.segments).toHaveLength(0);
    expect(result.confidence).toBeLessThan(0.3);
  });
});
