import type { FastifyInstance } from "fastify";
import {
  DEMO_SEARCH_RESULTS,
  SearchQuerySchema,
  SearchResponseSchema,
  type SearchResult,
} from "@sahaj/types";
import { CORPUS_SUGGESTIONS } from "@sahaj/corpus";
import { getIndexContext } from "../db";
import { parseOrThrow } from "../lib/validate";
import { retrieve, searchOfficial } from "../services/retrieval";
import { detectLang } from "../services/language";
import { consumeRateLimit } from "../services/rate-limit";
import { env } from "../config";
import { AppError } from "../lib/errors";

export async function searchRoutes(app: FastifyInstance): Promise<void> {
  app.get("/v1/search", async (req, reply) => {
    const limit = await consumeRateLimit(
      `rl:search:${req.ip}`,
      env.RATE_LIMIT_SEARCH_PER_IP_PER_MIN,
    );
    if (!limit.allowed) {
      reply.header("retry-after", String(limit.retryAfterSeconds));
      throw new AppError(429, "RATE_LIMITED", "Too many searches. Please wait a moment.");
    }

    const query = parseOrThrow(SearchQuerySchema, req.query);
    const { version: indexVersion, published } = await getIndexContext();
    const lang = detectLang(query.q);

    if (published) {
      const result = await retrieve(query.q, lang, {
        indexVersion,
        limit: query.limit,
        mode: "lexical-only",
      });
      const results =
        result.source === "db"
          ? result.chunks.flatMap(({ id, score }) => {
              const citation = result.citations.get(id);
              return citation
                ? [{ title: citation.title, url: citation.url, snippet: citation.snippet, score }]
                : [];
            })
          : [];
      return SearchResponseSchema.parse({ results, indexVersion });
    }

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
