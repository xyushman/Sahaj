import { beforeAll, describe, expect, it } from "vitest";
import { pingDb } from "../src/db";
import { reindexCorpus, rollbackIndex } from "../src/services/corpus-index";
import { retrieve } from "../src/services/retrieval";

/**
 * These tests exercise the Postgres path: the curated snapshot is written as a
 * new index version, then read back through hybrid retrieval. They are skipped
 * when no database is reachable, so `pnpm test` still works on a laptop with
 * only the in-process index.
 */
const dbUp = (await pingDb()) === "ok";

describe.skipIf(!dbUp)("postgres index", () => {
  beforeAll(async () => {
    await reindexCorpus();
  }, 30_000);

  it("swaps to a complete index version", async () => {
    const report = await reindexCorpus();
    expect(report.mode).toBe("postgres");
    expect(report.pages).toBe(19);
    expect(report.chunks).toBe(49);
    expect(report.facts).toBe(38);
  }, 30_000);

  it("returns corpus citation ids from the database", async () => {
    const result = await retrieve("minimum average monthly balance savings account", "en", {
      limit: 6,
      minScore: 0.12,
    });

    expect(result.source).toBe("db");
    expect(result.chunks.length).toBeGreaterThan(0);

    const ids = [...result.citations.keys()];
    expect(ids).toContain("savings.balance");
    expect(ids.every((id) => !/^[0-9a-f-]{36}$/.test(id))).toBe(true);

    const citation = result.citations.get("savings.balance");
    expect(citation?.url).toContain("au.bank.in");
    expect(citation?.pageType).toBe("html");
  }, 15_000);

  it("loads typed facts for the retrieved chunks", async () => {
    const result = await retrieve("minimum average monthly balance savings account", "en", {
      limit: 6,
      minScore: 0.12,
    });

    const fact = result.facts.find((item) => item.id === "fact.savings.min-balance-metro");
    expect(fact).toBeDefined();
    expect(fact?.value).toContain("2,500");
    expect(fact?.chunkId).toBe("savings.balance");
    expect(fact?.valueNum).toBe(2500);
  }, 15_000);

  it("falls back to the corpus for a question about an unknown entity", async () => {
    const result = await retrieve("personal loan for martian colony residents", "en", {
      limit: 6,
      minScore: 0.12,
    });
    expect(result.unknownTerms.length).toBeGreaterThan(0);
  }, 15_000);

  it("rolls the index pointer back and forward again", async () => {
    const before = await retrieve("minimum average monthly balance", "en", {
      limit: 3,
      minScore: 0.12,
    });
    expect(before.source).toBe("db");

    const rollback = await rollbackIndex();
    expect(rollback.mode).toBe("postgres");
    expect(rollback.to).toBeLessThan(rollback.from);
    expect(rollback.chunks).toBe(49);

    const after = await retrieve("minimum average monthly balance", "en", {
      limit: 3,
      minScore: 0.12,
    });
    expect(after.source).toBe("db");
    expect(after.chunks.length).toBeGreaterThan(0);

    // Restore a forward pointer so the rest of the suite (and the app) is not
    // left serving the previous generation.
    const rebuilt = await reindexCorpus();
    expect(rebuilt.indexVersion).toBeGreaterThan(rollback.to);
  }, 30_000);
});
