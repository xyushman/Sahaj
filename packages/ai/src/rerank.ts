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
