import type { RetrievedChunk } from "@sahaj/ai";
import { DEMO_CITATIONS, type Citation } from "@sahaj/types";

/**
 * Phase 1 demo retrieval over curated chunks.
 * Phase 2 swaps this for Postgres FTS + pgvector + RRF behind the same shape.
 */
export function retrieveDemoChunks(query: string, limit = 4): RetrievedChunk[] {
  const terms = query
    .toLowerCase()
    .split(/[^a-z0-9\u0900-\u097F]+/)
    .filter((term) => term.length > 2);

  const scored = DEMO_CITATIONS.map((citation) => {
    const haystack = `${citation.title} ${citation.snippet}`.toLowerCase();
    const hits = terms.filter((term) => haystack.includes(term)).length;
    return {
      id: citation.id,
      title: citation.title,
      url: citation.url,
      text: citation.snippet,
      score: 0.55 + hits * 0.1,
      pageType: citation.pageType,
    } satisfies RetrievedChunk;
  });

  return scored.sort((a, b) => b.score - a.score).slice(0, limit);
}

export function citationsByIds(ids: string[]): Citation[] {
  const unique = [...new Set(ids)];
  return DEMO_CITATIONS.filter((citation) => unique.includes(citation.id));
}
