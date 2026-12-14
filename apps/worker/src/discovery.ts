import { XMLParser, XMLValidator } from "fast-xml-parser";

export const CRAWLER_AGENT = "SahajCrawler";
export const AU_HOSTS = ["www.au.bank.in", "au.bank.in"];
export const AU_SITEMAP = "https://www.au.bank.in/sitemap-index.xml";
type Fetcher = typeof fetch;
export type UrlRule = { kind: "allow" | "deny"; pattern: string };
export type Candidate = { url: string; lastmod: string | null; linked?: boolean };

export function normalizeUrl(
  raw: string,
  hosts: readonly string[],
  base?: string,
  allowInsecure = false,
): string | null {
  try {
    const url = new URL(raw.trim(), base);
    const secure = url.protocol === "https:";
    // http is accepted only for an explicitly enabled host, which exists so a
    // local fixture can exercise the whole crawl path. Production stays https.
    if (!secure && !(allowInsecure && url.protocol === "http:")) return null;
    if (!hosts.includes(url.hostname)) return null;
    if (url.port && !allowInsecure) return null;
    if (url.username || url.password) return null;
    if (url.href.length > 2048) return null;
    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}

function matchesRule(value: string, pattern: string): boolean {
  if (!pattern || pattern.length > 2048) return false;
  const end = pattern.endsWith("$");
  const fragments = (end ? pattern.slice(0, -1) : pattern).split("*");
  if (!value.startsWith(fragments[0]!)) return false;
  let position = fragments[0]!.length;
  for (const fragment of fragments.slice(1, -1)) {
    const next = value.indexOf(fragment, position);
    if (next < 0) return false;
    position = next + fragment.length;
  }
  if (fragments.length === 1) return !end || value.length === position;
  const last = fragments.at(-1)!;
  return end
    ? value.endsWith(last) && value.length - last.length >= position
    : value.includes(last, position);
}

export function allowedByRules(url: string, rules: readonly UrlRule[]): boolean {
  const path = new URL(url).pathname + new URL(url).search;
  const matches = (rule: UrlRule) =>
    matchesRule(rule.pattern.startsWith("/") ? path : url, rule.pattern);
  return (
    !rules.some((rule) => rule.kind === "deny" && matches(rule)) &&
    (!rules.some((rule) => rule.kind === "allow") ||
      rules.some((rule) => rule.kind === "allow" && matches(rule)))
  );
}

export function robotsPolicy(text: string): (url: string) => boolean {
  const groups: Array<{ agents: string[]; rules: UrlRule[] }> = [];
  let group = { agents: [] as string[], rules: [] as UrlRule[] };
  for (const line of text.split(/\r?\n/u)) {
    const [key, ...parts] = (line.split("#")[0] ?? "").split(":");
    const value = parts.join(":").trim();
    switch (key?.trim().toLowerCase()) {
      case "user-agent":
        if (group.rules.length) {
          groups.push(group);
          group = { agents: [], rules: [] };
        }
        group.agents.push(value.toLowerCase());
        break;
      case "allow":
      case "disallow":
        if (group.agents.length) {
          group.rules.push({
            kind: key.trim().toLowerCase() === "allow" ? "allow" : "deny",
            pattern: value,
          });
        }
    }
  }
  groups.push(group);
  const exact = groups.filter(({ agents }) => agents.includes(CRAWLER_AGENT.toLowerCase()));
  const rules = (exact.length ? exact : groups.filter(({ agents }) => agents.includes("*")))
    .flatMap(({ rules }) => rules)
    .sort(
      (a, b) =>
        b.pattern.length - a.pattern.length ||
        Number(b.kind === "allow") - Number(a.kind === "allow"),
    );
  return (url) => {
    const { pathname, search } = new URL(url);
    return rules.find((rule) => matchesRule(pathname + search, rule.pattern))?.kind !== "deny";
  };
}

export class CrawlFetchError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
    readonly chain: string[] = [],
  ) {
    super(message);
  }
}

export async function fetchPublic(
  source: string,
  options: {
    hosts: readonly string[];
    allowed?: (url: string) => boolean;
    fetcher?: Fetcher;
    maxBytes: number;
    /** Permit http and an explicit port for these hosts. Fixture use only. */
    allowInsecure?: boolean;
  },
): Promise<{
  url: string;
  chain: string[];
  body: Uint8Array<ArrayBuffer>;
  contentType: string;
  status: number;
}> {
  const fetcher = options.fetcher ?? fetch;
  const signal = AbortSignal.timeout(20_000);
  const chain: string[] = [];
  let url = normalizeUrl(source, options.hosts, undefined, options.allowInsecure);
  while (url && chain.length < 6) {
    if (options.allowed && !options.allowed(url))
      throw new CrawlFetchError("URL excluded by crawl rules", null, chain);
    if (chain.includes(url)) throw new CrawlFetchError("Redirect loop", null, chain);
    chain.push(url);
    const response = await fetcher(url, {
      redirect: "manual",
      signal,
      headers: { "user-agent": CRAWLER_AGENT },
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      const location = response.headers.get("location");
      url = location
        ? normalizeUrl(location, options.hosts, url, options.allowInsecure)
        : null;
      if (!url) throw new CrawlFetchError("Redirect target excluded", response.status, chain);
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new CrawlFetchError(`HTTP ${response.status}`, response.status, chain);
    }
    if (Number(response.headers.get("content-length")) > options.maxBytes) {
      await response.body?.cancel();
      throw new CrawlFetchError("Response exceeds byte limit", response.status, chain);
    }
    const reader = response.body?.getReader();
    if (!reader) throw new CrawlFetchError("Empty response", response.status, chain);
    const parts: Uint8Array[] = [];
    let length = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > options.maxBytes) {
        await reader.cancel();
        throw new CrawlFetchError("Response exceeds byte limit", response.status, chain);
      }
      parts.push(value);
    }
    const body = new Uint8Array(length);
    let offset = 0;
    for (const part of parts) {
      body.set(part, offset);
      offset += part.byteLength;
    }
    return {
      url,
      chain,
      body,
      contentType: response.headers.get("content-type") ?? "",
      status: response.status,
    };
  }
  throw new CrawlFetchError("Invalid URL or too many redirects", null, chain);
}

const parser = new XMLParser({
  ignoreAttributes: true,
  removeNSPrefix: true,
  parseTagValue: false,
  isArray: (_name, path) => path === "urlset.url" || path === "sitemapindex.sitemap",
});
const MAX_XML_BYTES = 12 * 1024 * 1024;
type SitemapEntry = { loc?: string; lastmod?: string };

export async function discover(
  roots: readonly string[],
  hosts: readonly string[],
  permitted: (url: string) => boolean,
  maxPages: number,
  fetcher?: Fetcher,
  allowInsecure = false,
): Promise<{ pages: Candidate[]; truncated: boolean }> {
  const pages = new Map<string, Candidate>();
  const pending = [...roots];
  const visited = new Set<string>();
  while (pending.length) {
    const raw = pending.shift()!;
    const sitemap = normalizeUrl(raw, hosts, undefined, allowInsecure);
    if (!sitemap) throw new Error(`Sitemap outside allowlisted hosts: ${raw}`);
    if (visited.has(sitemap)) continue;
    if (visited.size >= 100) throw new Error("Sitemap traversal exceeded 100 documents");
    visited.add(sitemap);
    const { body } = await fetchPublic(sitemap, {
      hosts,
      fetcher,
      maxBytes: MAX_XML_BYTES,
      allowInsecure,
    });
    const xml = new TextDecoder().decode(body);
    if (/<!DOCTYPE/iu.test(xml) || XMLValidator.validate(xml) !== true)
      throw new Error("Invalid sitemap XML");
    const data = parser.parse(xml) as {
      sitemapindex?: { sitemap?: SitemapEntry[] };
      urlset?: { url?: SitemapEntry[] };
    };
    if (data.sitemapindex !== undefined) {
      for (const entry of data.sitemapindex.sitemap ?? []) {
        if (entry.loc) pending.push(entry.loc);
      }
    } else if (data.urlset !== undefined) {
      for (const entry of data.urlset.url ?? []) {
        if (!entry.loc) continue;
        const url = normalizeUrl(entry.loc, hosts, undefined, allowInsecure);
        if (!url || !permitted(url) || pages.has(url)) continue;
        if (pages.size >= maxPages) return { pages: [...pages.values()], truncated: true };
        const date = typeof entry.lastmod === "string" ? Date.parse(entry.lastmod) : NaN;
        pages.set(url, {
          url,
          lastmod: Number.isFinite(date) ? new Date(date).toISOString() : null,
        });
      }
    } else {
      throw new Error("Response was neither a sitemap index nor a URL set");
    }
  }
  return { pages: [...pages.values()], truncated: false };
}
