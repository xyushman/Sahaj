import { AU_HOSTS, CrawlFetchError, discover, fetchPublic, robotsPolicy } from "./discovery";

/**
 * Read-only crawl readiness check.
 *
 * Answers one question before anyone spends a crawl run on it: can this worker
 * actually discover AU pages right now? It fetches robots.txt and each sitemap,
 * prints what it would index, and writes nothing to Postgres.
 */
export interface PlanResult {
  sitemaps: Array<{ url: string; status: number | null; note: string; pages?: number }>;
  robots: { url: string; status: number | null; allowsRoot: boolean; allowsAll: boolean };
  totalPages: number;
  ready: boolean;
}

export async function planCrawl(
  sitemaps: readonly string[],
  options: { maxPages: number; fetcher?: typeof fetch },
): Promise<PlanResult> {
  const robotsUrl = "https://www.au.bank.in/robots.txt";
  let robots = { url: robotsUrl, status: null as number | null, allowsRoot: false, allowsAll: false };
  try {
    const result = await fetchPublic(robotsUrl, {
      hosts: AU_HOSTS,
      fetcher: options.fetcher,
      maxBytes: 512 * 1024,
    });
    const policy = robotsPolicy(new TextDecoder().decode(result.body));
    robots = {
      url: robotsUrl,
      status: result.status,
      allowsRoot: policy("https://www.au.bank.in/"),
      allowsAll: policy("https://www.au.bank.in/personal-banking/"),
    };
  } catch (error) {
    robots.status = error instanceof CrawlFetchError ? error.status : null;
  }

  const reports: PlanResult["sitemaps"] = [];
  let totalPages = 0;
  for (const sitemap of sitemaps) {
    try {
      const { pages, truncated } = await discover(
        [sitemap],
        AU_HOSTS,
        () => true,
        Math.max(1, options.maxPages - totalPages),
        options.fetcher,
      );
      totalPages += pages.length;
      reports.push({
        url: sitemap,
        status: 200,
        note: truncated ? `truncated at ${pages.length} URLs` : `${pages.length} URLs`,
        pages: pages.length,
      });
    } catch (error) {
      reports.push({
        url: sitemap,
        status: error instanceof CrawlFetchError ? error.status : null,
        note: error instanceof Error ? error.message : "unknown error",
      });
    }
  }

  return {
    sitemaps: reports,
    robots,
    totalPages,
    ready: robots.allowsRoot && totalPages > 0,
  };
}
