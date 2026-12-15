import { describe, expect, it } from "vitest";
import {
  allowedByRules,
  discover,
  fetchPublic,
  normalizeUrl,
  robotsPolicy,
} from "../src/discovery";
import { documentHash, extractDocument, makePassages, pdfPageSections } from "../src/extract";

const hosts = ["www.au.bank.in"];
const origin = "https://www.au.bank.in";

describe("origin policy", () => {
  it("refuses http and ports unless the origin is explicitly a fixture", () => {
    expect(normalizeUrl("http://127.0.0.1:9099/page", ["127.0.0.1"])).toBeNull();
    expect(normalizeUrl("https://127.0.0.1:9099/page", ["127.0.0.1"])).toBeNull();
    expect(normalizeUrl("http://127.0.0.1:9099/page", ["127.0.0.1"], undefined, true)).toBe(
      "http://127.0.0.1:9099/page",
    );
    expect(normalizeUrl("http://evil.example/page", ["127.0.0.1"], undefined, true)).toBeNull();
  });

  it("keeps https free of ports even for a fixture origin", () => {
    expect(normalizeUrl("https://127.0.0.1/page", ["127.0.0.1"], undefined, true)).toBe(
      "https://127.0.0.1/page",
    );
  });
});

describe("sitemap crawl inputs", () => {
  it("deduplicates nested sitemap URLs and applies robots and path rules", async () => {
    const response: typeof fetch = async (input) =>
      new Response(
        String(input).endsWith("index.xml")
          ? `<sitemapindex><sitemap><loc>${origin}/child.xml</loc></sitemap></sitemapindex>`
          : `<urlset><url><loc>${origin}/products/fd#one</loc><lastmod>2026-12-01</lastmod></url>
          <url><loc>${origin}/products/fd#two</loc></url><url><loc>${origin}/products/private</loc></url>
          <url><loc>https://elsewhere.example/products/</loc></url></urlset>`,
      );
    const robots = robotsPolicy("User-agent: *\nDisallow: /products/private");
    const result = await discover(
      [`${origin}/index.xml`],
      hosts,
      (url) => robots(url) && allowedByRules(url, [{ kind: "allow", pattern: "/products/*" }]),
      10,
      response,
    );
    expect(result).toEqual({
      pages: [{ url: `${origin}/products/fd`, lastmod: "2026-12-01T00:00:00.000Z" }],
      truncated: false,
    });
  });

  it("checks each redirect and rejects a response that exceeds the byte budget", async () => {
    const redirect: typeof fetch = async () =>
      new Response(null, {
        status: 302,
        headers: { location: "https://elsewhere.example/private" },
      });
    await expect(
      fetchPublic(`${origin}/url`, { hosts, fetcher: redirect, maxBytes: 10 }),
    ).rejects.toThrow("Redirect target excluded");
    const long: typeof fetch = async () => new Response("more than ten bytes");
    await expect(
      fetchPublic(`${origin}/url`, { hosts, fetcher: long, maxBytes: 10 }),
    ).rejects.toThrow("byte limit");
  });

  it("keeps HTML heading anchors and table cell spacing and discovers PDF links", async () => {
    const html = `<title>Fixed deposit</title><nav>Navigation</nav><main><h2 id="fees">Fees</h2>
      <table><tr><td>Amount</td><td>₹100</td></tr></table><p hidden>Hidden</p>
      <a href="/fees.pdf#page=2">See the schedule</a></main>`;
    const bytes = new TextEncoder().encode(html);
    const page = await extractDocument(bytes, "text/html; charset=utf-8", `${origin}/fd`);
    expect(page.links).toEqual(["/fees.pdf#page=2"]);
    expect(makePassages(page)).toEqual([
      { anchor: "fees", heading: "Fees", text: "Amount ₹100 See the schedule" },
    ]);
    expect(documentHash(page)).toEqual(
      documentHash(await extractDocument(bytes, "text/html", `${origin}/copy`)),
    );
  });
});

it("keeps a PDF table caption, column labels and values on the same cited page", () => {
  const fragment = (str: string, x: number, y: number, height: number, hasEOL = false) => ({
    str,
    transform: [height, 0, 0, height, x, y],
    width: str.length * 4,
    height,
    hasEOL,
  });
  const sections = pdfPageSections(
    [
      fragment("Daily limits", 20, 200, 16, true),
      fragment("Channel", 20, 175, 10),
      fragment("Limit", 150, 175, 10, true),
      fragment("ATM", 20, 160, 10),
      fragment("₹25,000", 150, 160, 10, true),
    ],
    3,
  );
  expect(
    makePassages({ title: "Card terms", kind: "pdf", lang: null, links: [], sections }),
  ).toEqual([
    { heading: "Daily limits", anchor: "page=3", text: "Channel | Limit\nATM | ₹25,000" },
  ]);
});
