import { describe, expect, it } from "vitest";
import { planCrawl } from "../src/plan";

const ROBOTS = "User-agent: *\nAllow: /\nDisallow: /sample-homepage\n";

function respond(status: number, body: string, contentType = "text/plain"): Response {
  return new Response(status === 200 ? body : null, {
    status,
    headers: { "content-type": contentType },
  });
}

describe("crawl readiness plan", () => {
  it("reports a blocked sitemap as not ready", async () => {
    const fetcher = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/robots.txt")) return respond(200, ROBOTS);
      return respond(403, "", "text/html");
    }) as typeof fetch;

    const plan = await planCrawl(["https://www.au.bank.in/sitemap-index.xml"], {
      maxPages: 10,
      fetcher,
    });

    expect(plan.robots.status).toBe(200);
    expect(plan.robots.allowsRoot).toBe(true);
    expect(plan.sitemaps[0]?.status).toBe(403);
    expect(plan.totalPages).toBe(0);
    expect(plan.ready).toBe(false);
  });

  it("counts pages when the sitemap answers", async () => {
    const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://www.au.bank.in/personal-banking/fixed-deposit</loc></url>
  <url><loc>https://www.au.bank.in/personal-banking/savings</loc></url>
</urlset>`;

    const fetcher = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/robots.txt")) return respond(200, ROBOTS);
      if (url.endsWith("sitemap-index.xml")) return respond(200, sitemap, "application/xml");
      return respond(404, "");
    }) as typeof fetch;

    const plan = await planCrawl(["https://www.au.bank.in/sitemap-index.xml"], {
      maxPages: 10,
      fetcher,
    });

    expect(plan.totalPages).toBe(2);
    expect(plan.sitemaps[0]?.pages).toBe(2);
    expect(plan.ready).toBe(true);
  });

  it("refuses to call the crawl ready when robots forbids it", async () => {
    const fetcher = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/robots.txt")) return respond(200, "User-agent: *\nDisallow: /\n");
      return respond(200, "<urlset><url><loc>https://www.au.bank.in/x</loc></url></urlset>");
    }) as typeof fetch;

    const plan = await planCrawl(["https://www.au.bank.in/sitemap-index.xml"], {
      maxPages: 10,
      fetcher,
    });

    expect(plan.robots.allowsRoot).toBe(false);
    expect(plan.ready).toBe(false);
  });
});
