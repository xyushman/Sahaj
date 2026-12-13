import { beforeAll, describe, expect, it } from "vitest";
import { buildServer } from "../src/server";
import { getPool, pingDb } from "../src/db";
import { reindexCorpus, rollbackIndex } from "../src/services/corpus-index";
import { retrieve } from "../src/services/retrieval";
import { runCrawlQueueOnce } from "../../worker/src/crawl";
import { ai, embeddingModelId } from "../src/ai";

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
  it("serves the crawled version through retrieval and Knowledge, then restores the snapshot", async () => {
    const app = await buildServer();
    const headers = { "x-admin-token": "dev-admin-token" };
    const host = "www.au.bank.in";
    const sitemap = `https://${host}/sitemap.xml`;
    const invalid = await app.inject({
      method: "POST",
      url: "/v1/admin/crawl/runs",
      headers,
      payload: { urls: ["https://example.com/private"] },
    });
    expect(invalid.statusCode).toBe(400);

    const post = await app.inject({
      method: "POST",
      url: "/v1/admin/crawl/runs",
      headers,
      payload: {},
    });
    expect(post.statusCode).toBe(202);
    const { runId } = post.json<{ runId: string }>();
    const fetched: typeof fetch = async (url) => {
      const path = new URL(String(url)).pathname;
      if (path === "/robots.txt") return new Response("User-agent: *\nAllow: /");
      if (path === "/sitemap.xml")
        return new Response(`<urlset><url><loc>https://${host}/fixture</loc></url></urlset>`);
      return new Response(
        "<title>Fixture terms</title><main><h1 id='rate'>Quarterly credit</h1><p>Interest on green savings deposits is credited quarterly under the published terms.</p></main>",
        { headers: { "content-type": "text/html" } },
      );
    };

    try {
      expect(
        await runCrawlQueueOnce(getPool(), {
          hosts: [host],
          sitemaps: [sitemap],
          maxPages: 10,
          requestIntervalMs: 0,
          embeddingModel: embeddingModelId,
          embed: (inputs) => ai.embeddings.embed(inputs),
          fetcher: fetched,
        }),
      ).toBe(true);
      const run = await app.inject({ url: `/v1/admin/crawl/runs/${runId}`, headers });
      expect(run.json()).toMatchObject({ status: "succeeded", pagesIndexed: 1 });
      const hit = await retrieve("green savings deposits quarterly credit", "en");
      expect(hit.source).toBe("db");
      expect(hit.chunks[0]?.url).toBe(`https://${host}/fixture#rate`);
      const sources = await app.inject({ url: "/v1/sources" });
      expect(sources.json()).toMatchObject({
        mode: "crawl",
        pages: [{ title: "Fixture terms", chunks: 1 }],
      });
      const id = sources.json().pages[0].id;
      const detail = await app.inject({ url: `/v1/sources/${id}` });
      expect(detail.json()).toMatchObject({ chunks: [{ anchor: "rate" }] });
    } finally {
      await rollbackIndex();
      await app.close();
    }
  });
});
