import type { FastifyInstance } from "fastify";
import {
  DEMO_SEARCH_RESULTS,
  SearchQuerySchema,
  SearchResponseSchema,
  type SearchResult,
} from "@sahaj/types";
import { getIndexVersion } from "../db";
import { parseOrThrow } from "../lib/validate";

export async function searchRoutes(app: FastifyInstance): Promise<void> {
  app.get("/v1/search", async (req) => {
    const query = parseOrThrow(SearchQuerySchema, req.query);
    const results = searchDemo(query.q, query.limit);
    const indexVersion = await getIndexVersion();

    return SearchResponseSchema.parse({ results, indexVersion });
  });
}

function searchDemo(q: string, limit: number): SearchResult[] {
  const terms = q
    .toLowerCase()
    .split(/[^a-z0-9\u0900-\u097F]+/)
    .filter((term) => term.length > 2);

  const ranked = DEMO_SEARCH_RESULTS.map((result) => {
    const haystack = `${result.title} ${result.snippet}`.toLowerCase();
    const hits = terms.filter((term) => haystack.includes(term)).length;
    return { ...result, score: Math.min(1, result.score + hits * 0.03) };
  }).sort((a, b) => b.score - a.score);

  const relevant = ranked.filter((result) =>
    terms.some((term) => `${result.title} ${result.snippet}`.toLowerCase().includes(term)),
  );

  return (relevant.length > 0 ? relevant : ranked).slice(0, limit);
}
