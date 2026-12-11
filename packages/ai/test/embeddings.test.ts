import { describe, expect, it } from "vitest";
import { cosineSimilarity, deterministicVector } from "../src/mock";

describe("deterministic embeddings", () => {
  it("returns the same vector for the same text", () => {
    const a = deterministicVector("minimum balance savings account", 256);
    const b = deterministicVector("minimum balance savings account", 256);
    expect(a).toEqual(b);
  });

  it("is normalised", () => {
    const vector = deterministicVector("fixed deposit interest rate", 128);
    const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
    expect(norm).toBeCloseTo(1, 5);
  });

  it("scores related banking text above unrelated text", () => {
    const query = deterministicVector("savings account minimum balance", 512);
    const related = deterministicVector(
      "the savings account requires a minimum average monthly balance",
      512,
    );
    const unrelated = deterministicVector(
      "a home loan processing fee and property documents",
      512,
    );

    expect(cosineSimilarity(query, related)).toBeGreaterThan(cosineSimilarity(query, unrelated));
  });

  it("respects the requested dimension", () => {
    expect(deterministicVector("sahaj", 64)).toHaveLength(64);
    expect(deterministicVector("sahaj", 1024)).toHaveLength(1024);
  });
});
