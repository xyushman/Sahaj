import { afterEach, describe, expect, it, vi } from "vitest";
import { GeminiChatProvider, GeminiEmbeddingProvider } from "../src/gemini";
import type { GenerationRequest } from "../src/types";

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

function stubFetch(response: () => Response) {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => response());
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

const bodyOf = (call: Call) => JSON.parse(String(call[1]?.body));
const headersOf = (call: Call) => call[1]?.headers as Record<string, string>;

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
    expect(message).toContain("retryDelay=11s");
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
