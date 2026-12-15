import type { RerankProvider, RetrievedChunk } from "./types";

function words(text: string): string[] {
  return (
    text
      .toLowerCase()
      .normalize("NFC")
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
  );
}

/** Rescore hybrid candidates using query coverage and a title match bonus. */
export class LexicalReranker implements RerankProvider {
  readonly name = "lexical";

  async rerank(query: string, chunks: RetrievedChunk[], topN: number): Promise<RetrievedChunk[]> {
    const terms = [...new Set(words(query))];
    if (!terms.length) return chunks.slice(0, topN);

    const matches = (term: string, tokens: string[]) =>
      tokens.some((token) => token === term || (term.length >= 4 && token.startsWith(term)));

    return chunks
      .map((chunk, rank) => {
        const title = words(chunk.title);
        const passage = words(chunk.text);
        const coverage = terms.reduce(
          (sum, term) => sum + (matches(term, title) ? 1 : matches(term, passage) ? 0.65 : 0),
          0,
        );
        return { chunk, score: 0.7 / (1 + 0.12 * rank) + (0.3 * coverage) / terms.length };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, topN)
      .map(({ chunk }) => chunk);
  }
}

/** Calls the local FlashRank adapter and keeps the original evidence objects. */
export class FlashRankReranker implements RerankProvider {
  readonly name = "flashrank";

  constructor(
    private readonly endpoint: string,
    private readonly timeoutMs = 5000,
  ) {}

  async rerank(query: string, chunks: RetrievedChunk[], topN: number): Promise<RetrievedChunk[]> {
    if (!chunks.length) return [];
    const response = await fetch(this.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(this.timeoutMs),
      body: JSON.stringify({
        query,
        passages: chunks.map(({ id, title, text }) => ({ id, text: title + "\n" + text })),
      }),
    });
    if (!response.ok) throw new Error(`FlashRank returned HTTP ${response.status}`);
    const { ids } = (await response.json()) as { ids: unknown };
    const byId = new Map(chunks.map((chunk) => [chunk.id, chunk]));
    if (
      !Array.isArray(ids) ||
      ids.length !== byId.size ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => typeof id !== "string" || !byId.has(id))
    )
      throw new Error("FlashRank returned an invalid ordering");
    return ids.slice(0, topN).map((id) => byId.get(id)!);
  }
}
