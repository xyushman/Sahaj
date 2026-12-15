import { describe, expect, it } from "vitest";
import {
  estimatePromptTokens,
  estimateResultUsage,
  estimateTokens,
  resolvePrice,
  usageCost,
} from "../src";

describe("token accounting", () => {
  it("estimates from characters and says so", () => {
    expect(estimateTokens("12345678")).toBe(2);
    const usage = estimateResultUsage(
      { message: "minimum balance?", lang: "en", chunks: [] },
      { segments: [{ text: "The minimum balance is ₹2,500.", citations: [] }] },
    );
    expect(usage.source).toBe("estimated");
    expect(usage.outputTokens).toBeGreaterThan(0);
    expect(usage.inputTokens).toBeGreaterThanOrEqual(
      estimatePromptTokens({
        message: "minimum balance?",
        lang: "en",
        chunks: [],
      }),
    );
  });
});

describe("list prices", () => {
  it("prices a known hosted model and scales by tokens", () => {
    const price = resolvePrice("gemini", "gemini-2.0-flash");
    expect(price).toMatchObject({ inputPerMTok: 0.1, outputPerMTok: 0.4, source: "list" });
    const cost = usageCost({ inputTokens: 1000, outputTokens: 100, source: "provider" }, price);
    expect(cost).toBeCloseTo(0.00014, 8);
  });

  it("treats local models as a real zero, not an unknown", () => {
    const price = resolvePrice("mock", "mock");
    expect(price).toMatchObject({ inputPerMTok: 0, outputPerMTok: 0, source: "local" });
    expect(usageCost({ inputTokens: 900, outputTokens: 90, source: "provider" }, price)).toBe(0);
  });

  it("returns null for a model with no configured price", () => {
    expect(resolvePrice("openai", "some-unlisted-model")).toBeNull();
    expect(usageCost({ inputTokens: 1, outputTokens: 1, source: "provider" }, null)).toBeNull();
  });

  it("lets env override both directions, but never half a price", () => {
    const override = resolvePrice("gemini", "gemini-2.0-flash", {
      inputPerMTok: 1,
      outputPerMTok: 2,
    });
    expect(override).toMatchObject({ inputPerMTok: 1, outputPerMTok: 2, source: "env" });
    const partial = resolvePrice("gemini", "gemini-2.0-flash", { inputPerMTok: 1 });
    expect(partial?.source).toBe("list");
  });

  it("matches dated model snapshots by prefix without guessing others", () => {
    expect(resolvePrice("openai", "gpt-4o-mini-2024-07-18")?.source).toBe("list");
    expect(resolvePrice("openai", "gpt-4o-mini-transcribe")).toBeNull();
  });
});
