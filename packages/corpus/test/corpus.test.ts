import { describe, expect, it } from "vitest";
import {
  CORPUS_FACTS,
  CORPUS_PAGES,
  allChunks,
  citationForChunk,
  factsForChunks,
} from "@sahaj/corpus";

describe("corpus integrity", () => {
  it("gives every chunk a resolvable citation", () => {
    for (const chunk of allChunks()) {
      const citation = citationForChunk(chunk.id);
      expect(citation, `missing citation for ${chunk.id}`).not.toBeNull();
      expect(citation?.url.startsWith("https://www.au.bank.in/")).toBe(true);
    }
  });

  it("points every fact at a chunk that exists", () => {
    const chunkIds = new Set(allChunks().map((chunk) => chunk.id));
    for (const fact of CORPUS_FACTS) {
      expect(chunkIds.has(fact.chunkId), `${fact.id} → ${fact.chunkId}`).toBe(true);
    }
  });

  it("keeps page and chunk ids unique", () => {
    const pageIds = CORPUS_PAGES.map((page) => page.id);
    expect(new Set(pageIds).size).toBe(pageIds.length);
    const chunkIds = allChunks().map((chunk) => chunk.id);
    expect(new Set(chunkIds).size).toBe(chunkIds.length);
  });

  it("returns facts by chunk and de-duplicates", () => {
    const facts = factsForChunks(["fd.rates", "fd.rates", "savings.balance"]);
    expect(facts.length).toBeGreaterThan(2);
    expect(facts.some((fact) => fact.id === "fact.fd.rate-2y")).toBe(true);
  });
});
