import type { FastifyInstance } from "fastify";
import {
  DEMO_SEARCH_RESULTS,
  SearchQuerySchema,
  SearchResponseSchema,
  type SearchResult,
} from "@sahaj/types";
import { CORPUS_SUGGESTIONS } from "@sahaj/corpus";
import { getIndexVersion } from "../db";
import { parseOrThrow } from "../lib/validate";
import { searchOfficial } from "../services/retrieval";
import { detectLang } from "../services/language";

export async function searchRoutes(app: FastifyInstance): Promise<void> {
  app.get("/v1/search", async (req) => {
    const query = parseOrThrow(SearchQuerySchema, req.query);
    const indexVersion = await getIndexVersion();
    const lang = detectLang(query.q);

    let results = searchOfficial(query.q, query.limit, lang);
    if (results.length === 0) {
      results = genericResults(query.q, query.limit);
    }

    return SearchResponseSchema.parse({ results, indexVersion });
  });
}

/**
 * Search is a gateway into chat, not a dead end. If no official page matches,
 * return the most useful official starting points rather than an empty list.
 */
function genericResults(q: string, limit: number): SearchResult[] {
  const terms = q
    .toLowerCase()
    .split(/[^a-z0-9\u0900-\u097F]+/)
    .filter((term) => term.length > 2);

  const ranked = DEMO_SEARCH_RESULTS.map((result) => {
    const haystack = `${result.title} ${result.snippet}`.toLowerCase();
    const hits = terms.filter((term) => haystack.includes(term)).length;
    return { ...result, score: Math.min(1, result.score + hits * 0.03) };
  }).sort((a, b) => b.score - a.score);

  return ranked.slice(0, limit);
}

export const SEARCH_SUGGESTIONS = CORPUS_SUGGESTIONS;
