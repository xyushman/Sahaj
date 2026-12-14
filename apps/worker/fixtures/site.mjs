/**
 * A tiny HTTP origin that looks like a bank's public site.
 *
 * The AU origin answers the crawler with 403 and its robots policy asks for
 * nothing unusual, so the live path cannot be exercised against it. This server
 * exists so `scripts/prove-crawl.mjs` can run the *real* crawler over the *real*
 * network stack — sitemap discovery, robots, redirects, HTML extraction, link
 * following, embeddings, publication — against pages whose expected answers are
 * known. It is a fixture, not a stand-in for AU: every page below says so.
 *
 * Start it directly for manual poking:
 *   node apps/worker/fixtures/site.mjs 9099
 */
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

const PAGES = {
  "/": {
    title: "Sahaj demo bank — fixture site",
    body: `
      <h1>Sahaj demo bank</h1>
      <p>This is a local fixture for the crawler. It is not AU Small Finance Bank.</p>
      <p>Read the <a href="/savings-account.html">savings account</a> page,
      the <a href="/fixed-deposit.html">fixed deposit</a> page, or the
      <a href="/branch-locker.html">locker</a> page.</p>`,
  },
  "/savings-account.html": {
    title: "Savings account — Sahaj demo bank",
    body: `
      <h1>Savings account</h1>
      <h2>Monthly balance</h2>
      <p>The minimum average monthly balance is ₹3,100 for a savings account.</p>
      <p>Interest is credited quarterly. This figure is illustrative and belongs to a fixture.</p>
      <h2>Documents</h2>
      <p>The following documents are accepted as address proof: electricity bill, water bill,
      rent agreement, or passport.</p>`,
  },
  "/fixed-deposit.html": {
    title: "Fixed deposit — Sahaj demo bank",
    body: `
      <h1>Fixed deposit</h1>
      <h2>Rate</h2>
      <p>The interest rate is 7.25% for a fixed deposit below one crore.</p>
      <p>Interest is compounded quarterly and paid at maturity.</p>
      <h2>Premature closure</h2>
      <p>Premature closure carries a penalty of 0.50% on the applicable rate.</p>`,
  },
  // Never listed in the sitemap and never linked. The crawler must not index
  // it: the sitemap defines coverage, and a stray page is not coverage.
  "/branch-locker.html": {
    title: "Locker facility — Sahaj demo bank",
    body: `
      <h1>Locker facility</h1>
      <p>The annual locker fee is ₹1,200 for a small locker at this fixture branch.</p>
      <p>This page is intentionally absent from the sitemap.</p>`,
  },
};

const SITEMAP = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>__ORIGIN__/</loc><lastmod>2026-12-14</lastmod></url>
  <url><loc>__ORIGIN__/savings-account.html</loc><lastmod>2026-12-14</lastmod></url>
  <url><loc>__ORIGIN__/fixed-deposit.html</loc><lastmod>2026-12-14</lastmod></url>
  <url><loc>__ORIGIN__/moved.html</loc><lastmod>2026-12-14</lastmod></url>
</urlset>`;

function page(origin, path) {
  const found = PAGES[path];
  if (!found) return null;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><title>${found.title}</title>
<link rel="canonical" href="${origin}${path}" /></head>
<body><main>${found.body}</main>
<p><a href="/">Fixture home</a></p></body></html>`;
}

export function startFixtureSite(port = 0) {
  const server = createServer((req, res) => {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const path = (req.url ?? "/").split("?")[0] ?? "/";

    if (path === "/robots.txt") {
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
      res.end("User-agent: *\nAllow: /\n");
      return;
    }
    if (path === "/sitemap.xml") {
      res.writeHead(200, { "content-type": "application/xml; charset=utf-8" });
      res.end(SITEMAP.replaceAll("__ORIGIN__", origin));
      return;
    }
    if (path === "/moved.html") {
      res.writeHead(301, { location: "/savings-account.html" });
      res.end();
      return;
    }
    const html = page(origin, path);
    if (!html) {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
      return;
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(html);
  });

  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => {
      resolve({
        origin: `http://127.0.0.1:${server.address().port}`,
        sitemap: `http://127.0.0.1:${server.address().port}/sitemap.xml`,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const site = await startFixtureSite(Number(process.argv[2] ?? 9099));
  console.log(`fixture site on ${site.origin}`);
  console.log(`sitemap      ${site.sitemap}`);
}
