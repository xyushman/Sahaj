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
  it("stages crawled facts, prevents conflicted answers, and audits reviewed values", async () => {
    const app = await buildServer();
    const headers = { "x-admin-token": "dev-admin-token" };
    const host = "www.au.bank.in";
    const origin = `https://${host}`;
    const pages = new Map([
      [
        "/review/fee-a",
        "<title>Debit Card</title><main><h2 id='fees'>Charges</h2><p>The annual fee is ₹100.</p></main>",
      ],
      [
        "/review/fee-b",
        "<title>Debit Card</title><main><h2 id='fees'>Charges</h2><p>The annual fee is ₹200.</p></main>",
      ],
      [
        "/review/eligibility",
        "<title>Home Loan</title><main><h2 id='eligibility'>Eligibility</h2><p>The minimum age is 21 years. Effective from 2020-01-01.</p></main>",
      ],
      [
        "/review/fee-archive",
        "<title>Debit Card</title><main><h2>Archive</h2><p>The annual fee is ₹300. Effective from 2000-01-01. Valid until 2020-01-01.</p></main>",
      ],
    ]);
    const fetcher: typeof fetch = async (input) => {
      const path = new URL(String(input)).pathname;
      if (path === "/robots.txt") return new Response("User-agent: *\nAllow: /");
      if (path === "/sitemap.xml")
        return new Response(
          `<urlset>${[...pages.keys()].map((url) => `<url><loc>${origin}${url}</loc></url>`).join("")}</urlset>`,
        );
      return new Response(pages.get(path), { headers: { "content-type": "text/html" } });
    };
    const start = await app.inject({
      method: "POST",
      url: "/v1/admin/crawl/runs",
      headers,
      payload: {},
    });
    expect(start.statusCode).toBe(202);
    const { runId } = start.json<{ runId: string }>();

    const search = async () =>
      (await app.inject({ url: "/v1/search?q=annual%20fee&limit=10" }))
        .json<{
          results: Array<{ url: string }>;
        }>()
        .results.map(({ url }) => url);

    try {
      expect(
        await runCrawlQueueOnce(getPool(), {
          hosts: [host],
          sitemaps: [`${origin}/sitemap.xml`],
          maxPages: 10,
          requestIntervalMs: 0,
          embeddingModel: embeddingModelId,
          fetcher,
          embed: (items) => ai.embeddings.embed(items),
        }),
      ).toBe(true);
      const run = await app.inject({ url: `/v1/admin/crawl/runs/${runId}`, headers });
      expect(run.json()).toMatchObject({ status: "succeeded", pagesIndexed: 4 });
      const conflicts = (await app.inject({ url: "/v1/admin/conflicts", headers })).json<{
        conflicts: Array<{ id: string; facts: Array<{ id: string; value: string; url: string }> }>;
      }>().conflicts;
      expect(conflicts).toHaveLength(1);
      const conflict = conflicts[0]!;
      expect(conflict.facts.map(({ value }) => value)).toEqual(["₹100", "₹200"]);
      expect(conflict.facts[0]?.url).toBe(`${origin}/review/fee-a#fees`);
      expect(await search()).not.toContain(`${origin}/review/fee-a#fees`);

      const wrongRoute = await app.inject({
        method: "PATCH",
        url: `/v1/admin/facts/${conflict.facts[0]!.id}`,
        headers,
        payload: { status: "ok", note: "Attempt an individual approval" },
      });
      expect(wrongRoute.statusCode).toBe(409);
      const resolution = await app.inject({
        method: "PATCH",
        url: `/v1/admin/conflicts/${conflict.id}`,
        headers,
        payload: {
          status: "resolved",
          acceptedFactId: conflict.facts[0]!.id,
          note: "Confirmed against the official schedule",
        },
      });
      expect(resolution.statusCode).toBe(200);
      expect(await search()).toContain(`${origin}/review/fee-a#fees`);
      expect(await search()).not.toContain(`${origin}/review/fee-b#fees`);

      const pending = (await app.inject({ url: "/v1/admin/facts", headers })).json<{
        facts: Array<{ id: string; attribute: string; effectiveFrom: string }>;
      }>().facts;
      const eligibility = pending.find(({ attribute }) => attribute === "eligibility_min_age");
      expect(eligibility?.effectiveFrom).toBe("2020-01-01");
      const approved = await app.inject({
        method: "PATCH",
        url: `/v1/admin/facts/${eligibility!.id}`,
        headers,
        payload: { status: "ok", note: "Confirmed eligibility on the source page" },
      });
      expect(approved.statusCode).toBe(200);

      const sources = (await app.inject({ url: "/v1/sources" })).json<{
        facts: number;
        pages: Array<{ id: string; url: string }>;
      }>();
      expect(sources.facts).toBe(2);
      const page = sources.pages.find(({ url }) => url === `${origin}/review/fee-a`);
      const detail = await app.inject({ url: `/v1/sources/${page!.id}` });
      expect(detail.json()).toMatchObject({ facts: [{ attribute: "annual_fee", value: "₹100" }] });
      const audit = await getPool().query("SELECT action FROM audit_log WHERE entity_id = $1", [
        conflict.id,
      ]);
      expect(audit.rows).toContainEqual({ action: "content-conflict.review" });
    } finally {
      await rollbackIndex();
      await app.close();
    }
  });

  it("exports database-backed operational gauges on /v1/metrics", async () => {
    const app = await buildServer();
    try {
      const res = await app.inject({ url: "/v1/metrics" });
      expect(res.statusCode).toBe(200);
      expect(res.headers["content-type"]).toContain("text/plain");
      expect(res.body).toContain("sahaj_requests_total");
      expect(res.body).toMatch(/^sahaj_index_version \d+$/m);
      expect(res.body).toMatch(/^sahaj_stale_findings \d+$/m);
      expect(res.body).toMatch(/^sahaj_crawl_inflight \d+$/m);
    } finally {
      await app.close();
    }
  });

  it("reports the crawl schedule state and stale findings to the console", async () => {
    const app = await buildServer();
    const headers = { "x-admin-token": "dev-admin-token" };
    const previous = process.env.CRAWL_REFRESH_HOURS;
    process.env.CRAWL_REFRESH_HOURS = "12";
    try {
      const body = (await app.inject({ url: "/v1/admin/crawl/runs", headers })).json<{
        schedule: {
          enabled: boolean;
          refreshHours: number;
          lastSuccessAt: string | null;
          lastScheduledAt: string | null;
          nextDueAt: string | null;
          queuedRunId: string | null;
        };
        stale: unknown[];
        runs: Array<{ triggerType: string }>;
      }>();
      expect(body.schedule).toMatchObject({ enabled: true, refreshHours: 12 });
      expect(Array.isArray(body.stale)).toBe(true);
      expect(Array.isArray(body.runs)).toBe(true);
      for (const run of body.runs)
        expect(["manual", "schedule", "retry"]).toContain(run.triggerType);
    } finally {
      if (previous === undefined) delete process.env.CRAWL_REFRESH_HOURS;
      else process.env.CRAWL_REFRESH_HOURS = previous;
      await app.close();
    }
  });
});
