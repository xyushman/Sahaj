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

  it("keeps source prose and figures that a brief localized summary omits", async () => {
    const provider = new MockChatProvider();
    const result = await provider.generate({
      message: "बचत खाते का ब्याज कब जमा होता है?",
      lang: "hi",
      chunks: [
        {
          id: "savings.interest",
          title: "Savings Accounts — Savings interest",
          url: "https://www.au.bank.in/savings",
          text: "Interest is calculated daily and credited quarterly at 3.50% per annum.",
          score: 0.9,
          localized: { hi: "बचत खाते पर ब्याज मिलता है।" },
        },
      ],
      facts: ["AU Savings Account / Interest credit frequency: Quarterly [savings.interest]"],
    });

    expect(result.segments).toHaveLength(1);
    expect(result.segments[0]?.citations).toEqual(["savings.interest"]);
    expect(result.segments[0]?.text).toContain(
      "Interest is calculated daily and credited quarterly at 3.50% per annum.",
    );
    expect(result.segments[0]?.text).toContain("Interest credit frequency: Quarterly");

    const hinglish = await provider.generate({
      message: "savings account ka interest kab credit hota hai?",
      lang: "hinglish",
      chunks: [
        {
          id: "savings.interest",
          title: "Savings Accounts — Savings interest",
          url: "https://www.au.bank.in/savings",
          text: "Interest is calculated daily and credited quarterly.",
          score: 0.9,
          localized: { hinglish: "Savings account par interest milta hai." },
        },
      ],
    });
    expect(hinglish.segments[0]?.text).toContain("Official source text:");
    expect(hinglish.segments[0]?.text).toContain(
      "Interest is calculated daily and credited quarterly.",
    );
  });

  it("covers multi-part questions and keeps each fact on its cited chunk", async () => {
    const provider = new MockChatProvider();
    const chunks = [
      {
        id: "fd.tenure",
        title: "Fixed Deposit — Tenure and minimum amount",
        url: "https://www.au.bank.in/fd",
        text: "A fixed deposit can be opened for a minimum of ₹1,000. Tenures run from 7 days to 10 years.",
        score: 0.9,
        localized: { hi: "एफडी की न्यूनतम राशि ₹1,000 है।" },
      },
      {
        id: "fees.closure",
        title: "Savings Account — Closure charges",
        url: "https://www.au.bank.in/fees",
        text: "Closing an account within 12 months attracts a fee of ₹500.",
        score: 0.8,
        localized: { hi: "समय से पहले खाता बंद करने पर शुल्क लगता है।" },
      },
    ];
    const result = await provider.generate({
      message:
        "FD minimum amount kya hai aur savings account jaldi band karne par kitna charge hai?",
      lang: "hi",
      chunks,
      facts: [
        "AU Fixed Deposit / Minimum deposit: ₹1,000 [fd.tenure]",
        "AU Savings Account / Closure within 12 months: ₹500 [fees.closure]",
      ],
      coverage: 4,
      parts: ["FD minimum amount", "savings account closure charge"],
    });

    expect(result.segments).toHaveLength(2);
    expect(result.segments.map((segment) => segment.citations[0]).sort()).toEqual([
      "fd.tenure",
      "fees.closure",
    ]);
    for (const segment of result.segments) {
      expect(segment.citations).toHaveLength(1);
      if (segment.citations[0] === "fd.tenure") {
        expect(segment.text).toContain("₹1,000");
      } else {
        expect(segment.text).toContain("₹500");
      }
    }
  });

  it("includes typed facts alongside English chunk prose", async () => {
    const provider = new MockChatProvider();
    const result = await provider.generate({
      message: "What is the minimum opening amount for an FD?",
      lang: "en",
      chunks: [
        {
          id: "fd.tenure",
          title: "Fixed Deposit — Tenure and minimum amount",
          url: "https://www.au.bank.in/fd",
          text: "A fixed deposit can be opened for a minimum of ₹1,000.",
          score: 0.9,
        },
      ],
      facts: ["AU Fixed Deposit / Tenure: 7 days to 10 years [fd.tenure]"],
    });

    expect(result.segments).toHaveLength(1);
    expect(result.segments[0]?.citations).toEqual(["fd.tenure"]);
    expect(result.segments[0]?.text).toContain("Tenure: 7 days to 10 years");
    expect(result.segments[0]?.text).not.toContain("[fd.tenure]");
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
