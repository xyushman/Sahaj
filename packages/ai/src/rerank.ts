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

    const passages = chunks.map((chunk) => ({
      title: words(chunk.title),
      heading: words(chunk.title.split(" — ").at(-1) ?? chunk.title),
      text: words(chunk.text),
    }));
    const weightedTerms = terms.map((term) => {
      const frequency = passages.filter(
        ({ title, text }) => matches(term, title) || matches(term, text),
      ).length;
      return { term, weight: frequency > 0 ? 1 + Math.log(chunks.length / frequency) : 0 };
    });
    const totalWeight = weightedTerms.reduce((sum, { weight }) => sum + weight, 0) || 1;

    return chunks
      .map((chunk, rank) => {
        const passage = passages[rank]!;
        const coverage = weightedTerms.reduce((sum, { term, weight }) => {
          const match = matches(term, passage.heading)
            ? 1
            : matches(term, passage.title)
              ? 0.85
              : matches(term, passage.text)
                ? 0.6
                : 0;
          return sum + weight * match;
        }, 0);
        return { chunk, score: 0.48 / (1 + 0.08 * rank) + (0.52 * coverage) / totalWeight };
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
