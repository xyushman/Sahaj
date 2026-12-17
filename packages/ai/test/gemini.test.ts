import { afterEach, describe, expect, it, vi } from "vitest";
import { GeminiChatProvider, GeminiEmbeddingProvider } from "../src/gemini";
import { createAiProviders } from "../src";
import type { AiConfig, GenerationRequest } from "../src/types";

const base = {
  apiKey: "test-key",
  chatModel: "gemini-3.5-flash",
  embeddingModel: "gemini-embedding-2",
  embeddingDimensions: 1024,
  timeoutMs: 5_000,
};

const request: GenerationRequest = {
  message: "What documents do I need?",
  lang: "en",
  chunks: [
    {
      id: "documents.resident",
      title: "Documents",
      url: "https://www.au.bank.in/documents",
      text: "Carry a PAN card and address proof.",
      score: 0.9,
    },
  ],
};

type Call = [url: string, init?: RequestInit];

function stubFetch(handler: (url: string, init?: RequestInit) => Response) {
  const fetch = vi.fn(async (url: string, init?: RequestInit) => handler(url, init));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

const bodyOf = (call: Call) => JSON.parse(String(call[1]?.body));
const headersOf = (call: Call) => call[1]?.headers as Record<string, string>;
const headerOf = (init?: RequestInit) =>
  (init?.headers as Record<string, string> | undefined)?.["x-goog-api-key"];
const chatOk = () => Response.json({ candidates: [{ content: { parts: [{ text: "ok" }] } }] });

function quotaResponse(quotaId: string, message: string, retryDelay?: string): Response {
  return Response.json(
    {
      error: {
        code: 429,
        message,
        status: "RESOURCE_EXHAUSTED",
        details: [{ violations: [{ quotaId }] }, ...(retryDelay ? [{ retryDelay }] : [])],
      },
    },
    { status: 429 },
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("Gemini chat adapter", () => {
  it("sends the key in a header, never in the URL", async () => {
    const fetch = stubFetch(() =>
      Response.json({ candidates: [{ content: { parts: [{ text: "ok" }] } }] }),
    );

    const provider = new GeminiChatProvider({ ...base, thinkingLevel: "low" });
    await provider.generate(request);

    const call = fetch.mock.calls[0]!;
    expect(call[0]).not.toContain("key=");
    expect(headersOf(call)["x-goog-api-key"]).toBe("test-key");
  });

  it("passes the question, chunk ids and multi-part list to the model", async () => {
    const fetch = stubFetch(() =>
      Response.json({
        candidates: [{ content: { parts: [{ text: '{"segments":[]}' }] } }],
      }),
    );
    const provider = new GeminiChatProvider(base);
    await provider.generate({
      ...request,
      parts: ["minimum balance", "documents needed"],
    });

    const body = bodyOf(fetch.mock.calls[0]!);
    const system = body.systemInstruction.parts[0].text as string;
    const user = body.contents[0].parts[0].text as string;
    expect(system).toContain("Use every relevant value from FACTS");
    expect(system).toContain("answer every part in the order asked");
    expect(user).toContain('<chunk id="documents.resident"');
    expect(user).toContain("Carry a PAN card and address proof.");
    expect(user).toContain("QUESTION PARTS (answer all, in this order):");
    expect(user).toContain("1. minimum balance");
    expect(user).toContain("2. documents needed");
  });

  it("turns thinking down so the first token is not a minute away", async () => {
    const fetch = stubFetch(() =>
      Response.json({ candidates: [{ content: { parts: [{ text: "ok" }] } }] }),
    );

    const provider = new GeminiChatProvider({ ...base, thinkingLevel: "low" });
    await provider.generate(request);

    expect(bodyOf(fetch.mock.calls[0]!).generationConfig.thinkingConfig).toEqual({
      thinkingLevel: "low",
    });
  });

  it("carries a thinking budget for 2.5-era models", async () => {
    const fetch = stubFetch(() =>
      Response.json({ candidates: [{ content: { parts: [{ text: "ok" }] } }] }),
    );

    const provider = new GeminiChatProvider({ ...base, thinkingBudget: 0 });
    await provider.generate(request);

    expect(bodyOf(fetch.mock.calls[0]!).generationConfig.thinkingConfig).toEqual({
      thinkingBudget: 0,
    });
  });

  it("routes through a configured base URL when the host is region-blocked", async () => {
    const fetch = stubFetch(() =>
      Response.json({ candidates: [{ content: { parts: [{ text: "ok" }] } }] }),
    );

    const provider = new GeminiChatProvider({
      ...base,
      baseUrl: "https://relay.example.test/api/gemini/",
    });
    await provider.generate(request);

    expect(fetch.mock.calls[0]![0]).toBe(
      "https://relay.example.test/api/gemini/models/gemini-3.5-flash:generateContent",
    );
    expect(headersOf(fetch.mock.calls[0]!)["x-goog-api-key"]).toBe("test-key");
    expect(headersOf(fetch.mock.calls[0]!)["x-sahaj-gemini-path"]).toBe(
      "models/gemini-3.5-flash:generateContent",
    );
  });

  it("omits the relay header for direct Google calls", async () => {
    const fetch = stubFetch(() =>
      Response.json({ candidates: [{ content: { parts: [{ text: "ok" }] } }] }),
    );

    await new GeminiChatProvider(base).generate(request);

    expect(headersOf(fetch.mock.calls[0]!)["x-sahaj-gemini-path"]).toBeUndefined();
    expect(fetch.mock.calls[0]![0]).toMatch(/^https:\/\/generativelanguage\.googleapis\.com\//);
  });

  it("keeps quotaId, message and retryDelay from a 429 error body", async () => {
    stubFetch(() =>
      Response.json(
        {
          error: {
            code: 429,
            message:
              "You exceeded your current quota. Quota exceeded for metric: generate_content_free_tier_requests",
            status: "RESOURCE_EXHAUSTED",
            details: [
              {
                violations: [
                  {
                    quotaMetric: "generate_content_free_tier_requests",
                    quotaId: "GenerateRequestsPerMinutePerProjectPerModel-FreeTier",
                  },
                ],
              },
              { retryDelay: "11s" },
            ],
          },
        },
        { status: 429 },
      ),
    );

    const provider = new GeminiChatProvider(base);
    const error = await provider.generate(request).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).toContain("Gemini chat failed (429)");
    expect(message).toContain("RESOURCE_EXHAUSTED");
    expect(message).toContain("PerMinute");
    // The provider quoted 11s; the pool benches for 1s more and rounds up.
    expect(message).toContain("retryDelay=12s");
  });

  it("benches briefly, not 30s, when retryDelay is 0s but prose quotes 0.78s", async () => {
    let now = 1_700_000_000_000;
    const nowSpy = vi.spyOn(Date, "now").mockImplementation(() => now);
    try {
      let calls = 0;
      const fetch = stubFetch(() => {
        calls += 1;
        return calls === 1
          ? quotaResponse(
              "GenerateRequestsPerMinutePerProjectPerModel-FreeTier",
              "Quota exceeded. Please retry in 0.78s.",
              "0s",
            )
          : chatOk();
      });
      const provider = new GeminiChatProvider(base);

      const error = await provider.generate(request).catch((caught: unknown) => caught);
      expect((error as Error).message).toContain("retryDelay=2s");

      now += 1_900;
      await provider.generate(request);
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it("uses the larger of the structured retryDelay and the fractional prose hint", async () => {
    stubFetch(() =>
      quotaResponse(
        "GenerateRequestsPerMinutePerProjectPerModel-FreeTier",
        "Quota exceeded for metric: generate_content_free_tier_requests. Please retry in 55.783187152s.",
        "55s",
      ),
    );

    const provider = new GeminiChatProvider(base);
    const error = await provider.generate(request).catch((caught: unknown) => caught);
    const message = (error as Error).message;
    // max(55s structured, 55.78s prose) + 1s safety margin, rounded up.
    expect(message).toContain("retryDelay=57s");
  });
});

describe("Gemini embeddings adapter", () => {
  it("labels passages and queries with asymmetric task types", async () => {
    const fetch = stubFetch(() => Response.json({ embeddings: [{ values: [0.1, 0.2] }] }));

    const provider = new GeminiEmbeddingProvider(base);
    await provider.embed(["a savings account passage"]);
    await provider.embed(["minimum balance?"], "query");

    const first = bodyOf(fetch.mock.calls[0]!);
    const second = bodyOf(fetch.mock.calls[1]!);
    expect(first.requests[0].taskType).toBe("RETRIEVAL_DOCUMENT");
    expect(second.requests[0].taskType).toBe("RETRIEVAL_QUERY");
    expect(first.requests[0].outputDimensionality).toBe(1024);
    expect(fetch.mock.calls[0]![0]).not.toContain("key=");
  });

  it("uses the configured base URL for embeddings too", async () => {
    const fetch = stubFetch(() => Response.json({ embeddings: [{ values: [0.1, 0.2] }] }));

    const provider = new GeminiEmbeddingProvider({
      ...base,
      baseUrl: "https://relay.example.test/api/gemini",
    });
    await provider.embed(["minimum balance?"], "query");

    expect(fetch.mock.calls[0]![0]).toBe(
      "https://relay.example.test/api/gemini/models/gemini-embedding-2:batchEmbedContents",
    );
  });
});

describe("Gemini key rotation", () => {
  it("round-robins requests across multiple keys", async () => {
    const fetch = stubFetch(() => chatOk());
    const provider = new GeminiChatProvider({
      ...base,
      apiKey: "",
      apiKeys: ["key-a", "key-b", "key-c"],
    });

    for (let i = 0; i < 4; i += 1) await provider.generate(request);

    const used = fetch.mock.calls.map((call) => headersOf(call)["x-goog-api-key"]);
    expect(used).toEqual(["key-a", "key-b", "key-c", "key-a"]);
    for (const call of fetch.mock.calls) expect(call[0]).not.toContain("key=");
  });

  it("benches a daily-quota key until its reset and keeps serving from the next key", async () => {
    const used: string[] = [];
    const fetch = stubFetch((_url, init) => {
      const key = headerOf(init)!;
      used.push(key);
      if (key === "key-a") {
        return quotaResponse(
          "GenerateRequestsPerDayPerProjectPerModel-FreeTier",
          "Quota exceeded for metric: generate_content_free_tier_requests, limit: 500. Please retry in 22h49m20.123s.",
        );
      }
      return chatOk();
    });
    const provider = new GeminiChatProvider({
      ...base,
      apiKey: "",
      apiKeys: ["key-a", "key-b"],
    });

    await provider.generate(request);
    expect(used).toEqual(["key-a", "key-b"]);

    used.length = 0;
    await provider.generate(request);
    await provider.generate(request);
    expect(used).toEqual(["key-b", "key-b"]);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("benches a per-minute key only for its retryDelay, then uses it again", async () => {
    let now = 1_700_000_000_000;
    const nowSpy = vi.spyOn(Date, "now").mockImplementation(() => now);
    try {
      let failA = true;
      const used: string[] = [];
      stubFetch((_url, init) => {
        const key = headerOf(init)!;
        used.push(key);
        if (key === "key-a" && failA) {
          return quotaResponse(
            "GenerateRequestsPerMinutePerProjectPerModel-FreeTier",
            "Quota exceeded for metric: generate_content_free_tier_requests.",
            "11s",
          );
        }
        return chatOk();
      });
      const provider = new GeminiChatProvider({
        ...base,
        apiKey: "",
        apiKeys: ["key-a", "key-b"],
      });

      await provider.generate(request);
      expect(used).toEqual(["key-a", "key-b"]);

      now += 5_000;
      used.length = 0;
      await provider.generate(request);
      expect(used).toEqual(["key-b"]);

      now += 7_000;
      failA = false;
      used.length = 0;
      await provider.generate(request);
      expect(used).toEqual(["key-a"]);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it("tries every key before failing and preserves the quota classification", async () => {
    const fetch = stubFetch(() =>
      quotaResponse(
        "GenerateRequestsPerDayPerProjectPerModel-FreeTier",
        "Quota exceeded for metric: generate_content_free_tier_requests, limit: 500. Please retry in 22h.",
      ),
    );
    const provider = new GeminiChatProvider({
      ...base,
      apiKey: "",
      apiKeys: ["key-a", "key-b", "key-c"],
    });

    const error = await provider.generate(request).catch((caught: unknown) => caught);
    expect(fetch).toHaveBeenCalledTimes(3);
    const message = (error as Error).message;
    expect(message).toContain("Gemini chat failed (429)");
    expect(message).toContain("PerDay");
    expect(message).toContain("gemini keys 0/3 ready");

    const second = await provider.generate(request).catch((caught: unknown) => caught);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect((second as Error).message).toContain("Gemini chat failed (429)");
    expect((second as Error).message).toContain("PerDay");

    const snapshot = provider.keyPoolSnapshot();
    expect(snapshot.total).toBe(3);
    expect(snapshot.ready).toBe(0);
    expect(snapshot.cooldowns).toHaveLength(3);
    expect(snapshot.lastFailure?.status).toBe(429);
    expect(snapshot.lastFailure?.detail).toContain("PerDay");
    expect(JSON.stringify(snapshot)).not.toContain("key-a");
  });

  it("retires a key rejected with API_KEY_INVALID", async () => {
    const used: string[] = [];
    stubFetch((_url, init) => {
      const key = headerOf(init)!;
      used.push(key);
      if (key === "key-bad") {
        return Response.json(
          {
            error: {
              code: 400,
              message: "API key not valid. Please pass a valid API key.",
              status: "INVALID_ARGUMENT",
            },
          },
          { status: 400 },
        );
      }
      return chatOk();
    });
    const provider = new GeminiChatProvider({
      ...base,
      apiKey: "",
      apiKeys: ["key-bad", "key-good"],
    });

    await provider.generate(request);
    used.length = 0;
    await provider.generate(request);
    expect(used).toEqual(["key-good"]);
  });

  it("shares one key pool between chat and embeddings", async () => {
    const config: AiConfig = {
      chatProvider: "gemini",
      embeddingProvider: "gemini",
      rerankProvider: "lexical",
      geminiApiKey: "",
      geminiApiKeys: ["key-a", "key-b"],
      geminiChatModel: "gemini-3.5-flash",
      geminiEmbeddingModel: "gemini-embedding-2",
      xaiBaseUrl: "https://api.x.ai/v1",
      xaiChatModel: "grok-3-mini",
      openaiBaseUrl: "https://api.openai.com/v1",
      openaiChatModel: "gpt-4o-mini",
      openaiEmbeddingModel: "text-embedding-3-small",
      unslothBaseUrl: "http://127.0.0.1:8888/v1",
      unslothApiKey: "local",
      unslothChatModel: "local-model",
      embeddingDimensions: 1024,
      chatTimeoutMs: 5_000,
      embeddingTimeoutMs: 5_000,
    };
    const used: string[] = [];
    stubFetch((url, init) => {
      const key = headerOf(init)!;
      used.push(key);
      if (key === "key-a") {
        return quotaResponse(
          "GenerateRequestsPerDayPerProjectPerModel-FreeTier",
          "Quota exceeded. Please retry in 22h.",
        );
      }
      if (url.includes("batchEmbedContents")) {
        return Response.json({ embeddings: [{ values: [0.1, 0.2] }] });
      }
      return chatOk();
    });

    const ai = createAiProviders(config);
    await ai.chat.generate(request);
    expect(used).toEqual(["key-a", "key-b"]);
    used.length = 0;
    const vectors = await ai.embeddings.embed(["minimum balance?"], "query");
    expect(vectors).toEqual([[0.1, 0.2]]);
    // key-a is still benched by the shared pool, so embeddings skip it.
    expect(used).toEqual(["key-b"]);
  });
});
