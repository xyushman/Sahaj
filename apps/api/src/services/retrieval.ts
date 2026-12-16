import type { Citation, Lang, SearchResult } from "@sahaj/types";
import type { RetrievedChunk } from "@sahaj/ai";
import { cosineSimilarity } from "@sahaj/ai";
import {
  CORPUS_PAGES,
  EN_STOPWORDS,
  QUERY_SYNONYMS,
  allChunks,
  citationForChunk,
  factsForChunks,
  localizedSummary,
  pageForChunk,
  type CorpusChunk,
  type CorpusFact,
} from "@sahaj/corpus";
import { ai, embeddingModelId, usesMultilingualE5 } from "../ai";
import { query as dbQuery } from "../db";
import { PUBLIC_FACT, PUBLIC_PASSAGE } from "./fact-policy";
import { normalizeQuery, tokenize, LOCAL_STOPWORDS, LOCAL_TERM_WORDS } from "./normalize";

export type RetrievalMode = "hybrid" | "lexical-only" | "vector-only";

export interface RetrievalResult {
  chunks: RetrievedChunk[];
  candidateIds: string[];
  citations: Map<string, Citation>;
  facts: CorpusFact[];
  bestScore: number;
  /** Content words that appear nowhere in the corpus. */
  unknownTerms: string[];
  /** Content words the corpus does recognise, used to separate off-topic from uncovered. */
  recognizedTerms: string[];
  /** Sub-questions when the request asked for more than one thing. */
  parts: string[];
  uncoveredParts?: string[];
  source: "corpus" | "db";
  tookMs: number;
}

interface IndexedDoc {
  chunk: CorpusChunk;
  pageId: string;
  title: string;
  tokens: string[];
  termFreq: Map<string, number>;
  length: number;
}

interface Bm25Index {
  docs: IndexedDoc[];
  idf: Map<string, number>;
  avgLength: number;
}

/** Question/routing words that never need to appear in a source page. */
const QUERY_WORDS = new Set([
  "compare",
  "comparison",
  "difference",
  "differ",
  "versus",
  "vs",
  "explain",
  "meaning",
  "mean",
  "overview",
  "details",
  "tell",
  "give",
  "list",
  "show",
  "want",
  "accept",
  "apply",
  "receive",
  "required",
  "crediting",
  "happen",
  "option",
  "need",
  "know",
]);

const index = buildIndex();
const corpusVocabulary = buildVocabulary();
const corpusVectors = new Map<string, number[]>();
let corpusVectorsPromise: Promise<void> | undefined;
let warnedDb = false;

async function ensureCorpusVectors(): Promise<void> {
  if (corpusVectors.size > 0) return;
  corpusVectorsPromise ??= (async () => {
    try {
      const vectors = await ai.embeddings.embed(index.docs.map((doc) => docText(doc)));
      index.docs.forEach((doc, i) => {
        const vector = vectors[i];
        if (vector && vector.length > 0) corpusVectors.set(doc.chunk.id, vector);
      });
    } catch {
      // BM25 still works; leave the map empty so cosine contributes zero.
    }
  })();
  await corpusVectorsPromise;
}

export async function retrieve(
  rawQuery: string,
  lang: Lang,
  options: {
    limit?: number;
    minScore?: number;
    indexVersion?: number;
    mode?: RetrievalMode;
    normalize?: boolean;
    strictProvider?: boolean;
    /** Internal: prevents recursive splitting inside mergeSubQueries. */
    split?: boolean;
    checkCoverage?: boolean;
  } = {},
): Promise<RetrievalResult> {
  if (options.split !== false) {
    const parts = splitSubQueries(rawQuery);
    if (parts.length > 1) {
      return retrieveSubQueries(parts, lang, options);
    }
  }

  const startedAt = Date.now();
  const limit = options.limit ?? 6;
  const minScore = options.minScore ?? 0.12;
  const normalize = options.normalize !== false;
  const tokens = tokenize(rawQuery);
  const normalized = normalize
    ? normalizeQuery(rawQuery)
    : {
        tokens,
        expandedTokens: tokens.filter((token) => !EN_STOPWORDS.has(token)),
        matchTokens: tokens.filter((token) => !EN_STOPWORDS.has(token)),
        expandedText: rawQuery,
        normalized: rawQuery.toLowerCase(),
      };
  const mode = options.mode ?? "hybrid";
  const known = normalized.matchTokens.filter(
    (token) =>
      token.length > 2 &&
      !LOCAL_STOPWORDS.has(token) &&
      !EN_STOPWORDS.has(token) &&
      !QUERY_WORDS.has(token) &&
      (corpusVocabulary.has(token) || LOCAL_TERM_WORDS.has(token)),
  );
  const unknownTerms = normalized.tokens.filter(
    (token) =>
      token.length > 2 &&
      !EN_STOPWORDS.has(token) &&
      !LOCAL_STOPWORDS.has(token) &&
      !LOCAL_TERM_WORDS.has(token) &&
      !QUERY_WORDS.has(token) &&
      !corpusVocabulary.has(token),
  );
  const translatedTerms = normalized.expandedTokens.filter(
    (term) => /^[a-z][a-z0-9]+$/u.test(term) && !normalized.tokens.includes(term),
  );
  const semanticQuery =
    lang !== "en" && translatedTerms.length > 0
      ? `${rawQuery}\n${translatedTerms.join(" ")}`
      : rawQuery;
  const queryVector =
    mode === "lexical-only"
      ? []
      : await embedQuery(
          usesMultilingualE5 ? semanticQuery : normalized.expandedText,
          options.strictProvider,
        );

  const fromDb = await retrieveFromDb(
    normalized.matchTokens,
    queryVector,
    limit,
    options.indexVersion,
    mode,
    rawQuery,
    options.strictProvider,
  );
  if (fromDb && (fromDb.live || fromDb.chunks.length > 0)) {
    return {
      ...fromDb,
      facts:
        fromDb.live || fromDb.facts.length > 0
          ? fromDb.facts
          : factsForChunks(fromDb.chunks.map((chunk) => chunk.id)),
      bestScore: fromDb.chunks[0]?.score ?? 0,
      unknownTerms: fromDb.live ? [] : unknownTerms,
      recognizedTerms: fromDb.live ? [] : known,
      parts: [],
      source: "db",
      tookMs: Date.now() - startedAt,
    };
  }

  if (mode !== "lexical-only") await ensureCorpusVectors();
  const bm25Scores = mode === "vector-only" ? [] : scoreBm25(index, normalized.matchTokens);

  const scored = index.docs.map((doc, i) => {
    const bm25 = bm25Scores[i] ?? 0;
    const vector = cosineSimilarity(queryVector, corpusVectors.get(doc.chunk.id) ?? []);
    const titleBonus = normalized.matchTokens.some((term) =>
      doc.title.toLowerCase().includes(term),
    )
      ? 0.05
      : 0;
    const keywordBonus = normalized.matchTokens.some((term) =>
      doc.chunk.keywords.some((keyword) => keyword.toLowerCase().includes(term)),
    )
      ? 0.04
      : 0;
    // Absolute BM25 saturation instead of per-query max-normalisation: a weak
    // query must not manufacture a 1.0 score just because everything is weak.
    const bm25Signal = bm25 / (bm25 + 7);
    const vectorSignal = Math.max(0, vector);
    const lexicalSignal = bm25Signal + titleBonus + keywordBonus;
    let score =
      mode === "vector-only"
        ? vectorSignal
        : mode === "lexical-only"
          ? clamp(lexicalSignal)
          : clamp(0.58 * bm25Signal + 0.36 * vectorSignal + titleBonus + keywordBonus);

    // A savings-account fee question is about shortfall and card charges, not
    // account closure. Without this, the shorter closure chunk wins on BM25
    // density even though the user never asked to close anything.
    const wantsClosure = /\b(close|closed|closure|band)\b/.test(normalized.normalized);
    if (
      mode !== "vector-only" &&
      doc.pageId === "fees" &&
      !wantsClosure &&
      /\bsavings?\b/.test(normalized.normalized) &&
      /\b(charges?|fees?)\b/.test(normalized.normalized)
    ) {
      score = clamp(score + (doc.chunk.heading.toLowerCase().includes("closure") ? -0.08 : 0.06));
    }

    return { doc, bm25, vector, score };
  });

  const ranked = scored.sort((a, b) => b.score - a.score);
  const strong = ranked.filter((entry) => entry.score >= minScore);

  // Keep a small nearest-page fallback for the honest cannot_find state.
  const picked = (strong.length > 0 ? strong : ranked.slice(0, 3)).slice(
    0,
    candidateLimit(limit, mode),
  );

  const chunks: RetrievedChunk[] = [];
  const citations = new Map<string, Citation>();

  for (const entry of picked) {
    const page = pageForChunk(entry.doc.chunk.id);
    if (!page) continue;
    const citation = citationForChunk(entry.doc.chunk.id);
    if (!citation) continue;
    citations.set(citation.id, citation);
    chunks.push({
      id: entry.doc.chunk.id,
      title: citation.title,
      url: citation.url,
      text: entry.doc.chunk.text,
      score: round(entry.score),
      pageType: page.pageType,
      localized: {
        hi: localizedSummary(page, "hi"),
        hinglish: localizedSummary(page, "hinglish"),
      },
    });
  }

  const selected = await rankCandidates(
    rawQuery,
    normalized.matchTokens,
    chunks,
    limit,
    mode,
    options.strictProvider,
  );
  return {
    chunks: selected,
    candidateIds: chunks.map(({ id }) => id),
    citations: selectCitations(citations, selected),
    facts: factsForChunks(selected.map((chunk) => chunk.id)),
    bestScore: chunks[0]?.score ?? 0,
    unknownTerms,
    recognizedTerms: known,
    parts: [],
    source: "corpus",
    tookMs: Date.now() - startedAt,
  };
}

/* ── Multi-part questions ───────────────────────────────────────────────── */

/**
 * Joiners that separate two independent questions. Deliberately explicit:
 * splitting on a bare "and" would cut "between 1 and 2 years" in half.
 */
const SUB_QUERY_SPLITTERS: RegExp[] = [
  /\?+\s+(?=[\p{L}\p{N}])/gu,
  /\s*[,;]\s*(?:and\s+|aur\s+|और\s+)?also[,:]?\s+/giu,
  /\s+\band\s+also\s+/giu,
  /\s+\badditionally[,]?\s+/giu,
  /\s+साथ\s+में\s+बताइए[,]?\s*/gu,
  /\s+साथ\s+ही\s+/gu,
  /\s+और\s+बताइए[,]?\s*/gu,
  /\s+तथा\s+/gu,
  /\s+saath\s+mein\s+bata(?:i?ye|o|ein)[,]?\s*/giu,
  /\s+aur\s+batai?ye[,]?\s*/giu,
  /\s+aur\s+batao[,]?\s*/giu,
];
const SPLIT_PREFIX = /^(?:also|and|aur|और|additionally|plus)\b[,:]?\s*/iu;
const MAX_PARTS = 3;

/**
 * A question that asks two things at once retrieves badly as one string: the
 * second half loses to the first half's neighbouring chunks. Splitting on
 * explicit joiners and merging per-part rankings keeps both answers citable.
 */
export function splitSubQueries(rawQuery: string): string[] {
  const comparison =
    /^(?:compare\s+(.+?)\s+(?:with|versus|vs\.?)\s+(.+)|(?:what is the )?difference between (.+?) and (.+))\??$/iu.exec(
      rawQuery.trim(),
    );
  let parts = comparison
    ? [comparison[1] ?? comparison[3]!, comparison[2] ?? comparison[4]!]
    : [rawQuery];
  for (const splitter of SUB_QUERY_SPLITTERS) {
    parts = parts.flatMap((part) => part.split(splitter));
  }

  const cleaned = parts
    .map((part) =>
      part
        .replace(SPLIT_PREFIX, "")
        .replace(/^[,;.\s]+/, "")
        .trim(),
    )
    .filter((part) => part.length >= 8 && contentWordCount(part) >= 2);

  if (cleaned.length < 2) return [rawQuery];
  return cleaned.slice(0, MAX_PARTS);
}

function contentWordCount(text: string): number {
  return tokenize(text).filter((token) => token.length > 2 && !EN_STOPWORDS.has(token)).length;
}

const GENERIC_EVIDENCE_TERMS = new Set([
  "bank",
  "au",
  "account",
  "product",
  "official",
  "information",
]);

function evidenceTerms(query: string): string[] {
  return normalizeQuery(query).expandedTokens.filter(
    (term) =>
      /^[a-z][a-z0-9]+$/u.test(term) && !QUERY_WORDS.has(term) && !GENERIC_EVIDENCE_TERMS.has(term),
  );
}

function strongestEvidence(terms: string[], chunks: RetrievedChunk[]): RetrievedChunk | undefined {
  if (!terms.length) return undefined;
  let best: RetrievedChunk | undefined;
  let bestHits = 0;
  for (const chunk of chunks) {
    const words = new Set(tokenize(`${chunk.title} ${chunk.text}`));
    const hits = terms.filter((term) => words.has(term)).length;
    if (hits > bestHits) {
      best = chunk;
      bestHits = hits;
    }
  }
  return best;
}

async function retrieveSubQueries(
  parts: string[],
  lang: Lang,
  options: {
    limit?: number;
    minScore?: number;
    indexVersion?: number;
    mode?: RetrievalMode;
    normalize?: boolean;
    strictProvider?: boolean;
    checkCoverage?: boolean;
  },
): Promise<RetrievalResult> {
  const startedAt = Date.now();
  const limit = options.limit ?? 6;
  const partTerms = parts.map(evidenceTerms);
  const checkCoverage = options.checkCoverage !== false;
  const anchors = partTerms.map((terms, i) => {
    const unique = terms.filter(
      (term) => !partTerms.some((other, j) => j !== i && other.includes(term)),
    );
    return unique.length ? unique : terms;
  });
  const attempts = await Promise.all(
    parts.map(async (part, i) => {
      const initial = await retrieve(part, lang, { ...options, split: false });
      const terms = anchors[i]!;
      // Retry only uncovered queries using the focused normalized vocabulary.
      if (!checkCoverage || !terms.length || strongestEvidence(terms, initial.chunks))
        return [initial];
      const retryQuery = terms.join(" ");
      if (!retryQuery || retryQuery === part.toLowerCase().trim()) return [initial];
      const retry = await retrieve(retryQuery, lang, { ...options, split: false });
      return [initial, retry];
    }),
  );
  const results = attempts.flat();

  const merged = new Map<
    string,
    { chunk: RetrievedChunk; score: number; hits: number; bestRank: number }
  >();

  for (const result of results) {
    result.chunks.forEach((chunk, rank) => {
      // Each part's own top chunk earns a bonus, so a two-part question can
      // surface both answers instead of two neighbours of the first one.
      const coverage = rank === 0 ? 0.1 : rank === 1 ? 0.04 : 0;
      const entry = merged.get(chunk.id);
      if (!entry) {
        merged.set(chunk.id, {
          chunk,
          score: chunk.score + coverage,
          hits: 1,
          bestRank: rank,
        });
        return;
      }
      entry.hits += 1;
      entry.score = Math.max(entry.score, chunk.score + coverage) + 0.03;
      entry.bestRank = Math.min(entry.bestRank, rank);
    });
  }

  const ranked = [...merged.values()]
    .sort((a, b) => b.score - a.score || a.bestRank - b.bestRank)
    .map((entry) => ({ ...entry.chunk, score: round(Math.min(1, entry.score)) }));
  const orderedByPart = attempts.map((results, i) => {
    const candidates = [
      ...new Map(results.flatMap(({ chunks }) => chunks.map((chunk) => [chunk.id, chunk]))).values(),
    ];
    const anchored = candidates.filter((chunk) => strongestEvidence(anchors[i]!, [chunk]));
    return anchored.length ? anchored : candidates;
  });
  // Put each sub-question's best evidence in the first slots of the context.
  const balanced = [0, 1].flatMap((rank) =>
    orderedByPart.flatMap((candidates) => candidates[rank] ?? []),
  );
  const top = [...new Map([...balanced, ...ranked].map((chunk) => [chunk.id, chunk])).values()].slice(
    0,
    limit,
  );
  const missing = checkCoverage
    ? anchors.filter((terms) => terms.length > 0 && !strongestEvidence(terms, top))
    : [];
  const replacements = missing.flatMap((terms) => strongestEvidence(terms, ranked) ?? []);
  const chunks = [
    ...new Map([...replacements, ...top].map((chunk) => [chunk.id, chunk])).values(),
  ].slice(0, limit);
  const ids = new Set(chunks.map((chunk) => chunk.id));
  const citations = new Map<string, Citation>();
  for (const result of results) {
    for (const [id, citation] of result.citations) {
      if (ids.has(id) && !citations.has(id)) citations.set(id, citation);
    }
  }

  const fromDb = results.every((result) => result.source === "db");
  const factsById = new Map<string, CorpusFact>();
  for (const result of results) {
    for (const fact of result.facts) {
      if (ids.has(fact.chunkId)) factsById.set(fact.id, fact);
    }
  }

  return {
    chunks,
    candidateIds: [...new Set(results.flatMap((result) => result.candidateIds))],
    citations,
    facts: fromDb ? [...factsById.values()] : factsForChunks(chunks.map((chunk) => chunk.id)),
    bestScore: chunks[0]?.score ?? 0,
    unknownTerms: intersectUnknown(attempts.map(([initial]) => initial!)),
    recognizedTerms: [...new Set(results.flatMap((result) => result.recognizedTerms))],
    parts,
    uncoveredParts: checkCoverage
      ? parts.filter((_, i) => anchors[i]!.length > 0 && !strongestEvidence(anchors[i]!, chunks))
      : [],
    source: fromDb ? "db" : "corpus",
    tookMs: Date.now() - startedAt,
  };
}

function intersectUnknown(results: RetrievalResult[]): string[] {
  const [first, ...rest] = results;
  if (!first) return [];
  return first.unknownTerms.filter((term) =>
    rest.every((result) => result.unknownTerms.includes(term)),
  );
}

export function searchOfficial(rawQuery: string, limit: number, lang: Lang = "en"): SearchResult[] {
  const normalized = normalizeQuery(rawQuery);
  const bm25Scores = scoreBm25(index, normalized.matchTokens);
  const maxBm25 = bm25Scores.reduce((max, score) => Math.max(max, score), 0) || 1;

  const byPage = new Map<
    string,
    { score: number; chunk: CorpusChunk; pageTitle: string; url: string; snippet: string }
  >();

  index.docs.forEach((doc, i) => {
    const bm25 = bm25Scores[i] ?? 0;
    if (bm25 <= 0) return;
    const page = pageForChunk(doc.chunk.id);
    if (!page) return;
    const score = 0.6 * (bm25 / maxBm25) + 0.4;
    const existing = byPage.get(page.id);
    if (!existing || existing.score < score) {
      byPage.set(page.id, {
        score,
        chunk: doc.chunk,
        pageTitle: page.title,
        url: page.url,
        snippet: localizedSummary(page, lang),
      });
    }
  });

  return [...byPage.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => ({
      title: entry.pageTitle,
      url: entry.url,
      snippet: entry.snippet,
      score: round(Math.min(0.99, entry.score)),
    }));
}

/* ── BM25 ───────────────────────────────────────────────────────────────── */

function buildVocabulary(): Set<string> {
  const vocabulary = new Set<string>();
  for (const doc of index.docs) {
    const text = `${doc.title} ${doc.chunk.text} ${doc.chunk.keywords.join(" ")}`;
    for (const token of tokenize(text)) vocabulary.add(token);
  }
  for (const targets of Object.values(QUERY_SYNONYMS)) {
    for (const target of targets) {
      for (const token of tokenize(target)) vocabulary.add(token);
    }
  }
  return vocabulary;
}

function buildIndex(): Bm25Index {
  const docs: IndexedDoc[] = allChunks().map((chunk) => {
    const page = pageForChunk(chunk.id);
    const title = page ? `${page.title} ${chunk.heading}` : chunk.heading;
    const tokens = tokenizeForIndex(`${title} ${chunk.text} ${chunk.keywords.join(" ")}`);
    const termFreq = new Map<string, number>();
    for (const token of tokens) termFreq.set(token, (termFreq.get(token) ?? 0) + 1);
    return {
      chunk,
      pageId: chunk.pageId,
      title,
      tokens,
      termFreq,
      length: tokens.length,
    };
  });

  const df = new Map<string, number>();
  for (const doc of docs) {
    for (const token of new Set(doc.tokens)) df.set(token, (df.get(token) ?? 0) + 1);
  }
  const idf = new Map<string, number>();
  const total = docs.length || 1;
  for (const [token, count] of df) {
    idf.set(token, Math.log(1 + (total - count + 0.5) / (count + 0.5)));
  }
  const avgLength = docs.reduce((sum, doc) => sum + doc.length, 0) / total;

  return { docs, idf, avgLength };
}

function scoreBm25(current: Bm25Index, queryTokens: string[]): number[] {
  const k1 = 1.4;
  const b = 0.72;
  return current.docs.map((doc) => {
    let score = 0;
    for (const token of queryTokens) {
      const tf = doc.termFreq.get(token) ?? 0;
      if (tf === 0) continue;
      const idf = current.idf.get(token) ?? 0;
      const denominator = tf + k1 * (1 - b + (b * doc.length) / (current.avgLength || 1));
      score += idf * ((tf * (k1 + 1)) / denominator);
    }
    return score;
  });
}

function tokenizeForIndex(text: string): string[] {
  return tokenize(text);
}

/* ── Embeddings ─────────────────────────────────────────────────────────── */

async function embedQuery(text: string, strict = false): Promise<number[]> {
  try {
    const [vector] = await ai.embeddings.embed([text], "query");
    if (!vector?.length && strict) throw new Error("Embedding provider returned no query vector");
    return vector ?? [];
  } catch (error) {
    if (strict) throw error;
    return [];
  }
}

function docText(doc: IndexedDoc): string {
  return `${doc.title} ${doc.chunk.text} ${doc.chunk.keywords.join(" ")}`;
}

/* ── Postgres hybrid retrieval (optional) ───────────────────────────────── */

interface DbChunkRow {
  id: string;
  corpus_id: string | null;
  page_id: string;
  title: string;
  canonical_url: string;
  content_type: "html" | "pdf";
  text: string;
  heading_path: string | null;
  anchor: string | null;
  last_seen_at: Date | null;
  rank?: number;
  score?: number;
  coverage?: number;
}

interface DbFactRow {
  corpus_id: string | null;
  product: string;
  attribute: string;
  value_text: string;
  value_num: string | number | null;
  unit: string | null;
  qualifier: string | null;
  effective_from: Date | string | null;
  page_corpus_id: string | null;
  chunk_corpus_id: string | null;
}

function candidateLimit(limit: number, mode: RetrievalMode): number {
  return mode === "hybrid" && ai.rerank.name !== "none" ? Math.max(limit, 20) : limit;
}

async function rankCandidates(
  query: string,
  terms: string[],
  chunks: RetrievedChunk[],
  limit: number,
  mode: RetrievalMode,
  strict = false,
) {
  if (mode !== "hybrid") return chunks.slice(0, limit);
  try {
    return await ai.rerank.rerank(
      ai.rerank.name === "flashrank" ? query : terms.join(" "),
      chunks,
      limit,
    );
  } catch (error) {
    if (strict) throw error;
    return chunks.slice(0, limit);
  }
}

function selectCitations(citations: Map<string, Citation>, chunks: RetrievedChunk[]) {
  const ids = new Set(chunks.map(({ id }) => id));
  return new Map([...citations].filter(([id]) => ids.has(id)));
}

async function retrieveFromDb(
  matchTokens: string[],
  queryVector: number[],
  limit: number,
  selectedVersion?: number,
  mode: RetrievalMode = "hybrid",
  rawQuery = "",
  strict = false,
): Promise<
  | (Omit<
      RetrievalResult,
      "facts" | "bestScore" | "source" | "tookMs" | "unknownTerms" | "recognizedTerms" | "parts"
    > & {
      facts: CorpusFact[];
      live: boolean;
    })
  | null
> {
  try {
    const state = await dbQuery<{ version: number; live: boolean }>(
      `SELECT version, EXISTS (SELECT 1 FROM crawl_runs WHERE index_version = version AND status = 'succeeded') AS live
       FROM (SELECT coalesce($1::int, active_index_version) AS version FROM index_state WHERE id = 1) s`,
      [selectedVersion ?? null],
    );
    const indexVersion = state.rows[0]?.version;
    if (!indexVersion) return null;
    const live = state.rows[0]!.live;

    const vectorLiteral = queryVector.length > 0 ? `[${queryVector.join(",")}]` : null;

    const ftsPromise =
      mode === "vector-only" || matchTokens.length === 0
        ? Promise.resolve({ rows: [] as DbChunkRow[] })
        : dbQuery<DbChunkRow>(
            `WITH public_chunks AS (
               SELECT c.id, c.corpus_id, c.page_id, coalesce(ip.title, p.title) AS title,
                 p.canonical_url, coalesce(ip.content_type, p.content_type) AS content_type, c.text,
                 c.heading_path, c.anchor, coalesce(ip.verified_at, p.last_seen_at) AS last_seen_at,
                 c.tsv
               FROM chunks c
               JOIN pages p ON p.id = c.page_id
               LEFT JOIN crawl_index_pages ip ON ip.index_version = c.index_version AND ip.page_id = c.page_id
              WHERE c.index_version = $1 AND ${PUBLIC_PASSAGE}
             ),
             terms AS (
               SELECT DISTINCT term,
                 quote_literal(term) || CASE WHEN length(term) >= 4 THEN ':*' ELSE '' END AS lex
               FROM unnest($2::text[]) AS t(term)
              WHERE length(term) > 0
             ),
             q AS (SELECT to_tsquery('simple', string_agg(lex, ' | ')) AS query FROM terms),
             stats AS (
               SELECT t.term, t.lex,
                 (SELECT count(*) FROM public_chunks pc
                   WHERE pc.tsv @@ to_tsquery('simple', t.lex))::float AS df
               FROM terms t
             ),
             total AS (SELECT greatest(count(*), 1)::float AS n FROM public_chunks)
             SELECT pc.id, pc.corpus_id, pc.page_id, pc.title, pc.canonical_url, pc.content_type,
               pc.text, pc.heading_path, pc.anchor, pc.last_seen_at,
               ts_rank_cd(pc.tsv, q.query) AS rank,
               (SELECT coalesce(sum(ln((total.n + 1.0) / (s.df + 1.0))), 0)
                  FROM stats s WHERE pc.tsv @@ to_tsquery('simple', s.lex)) AS coverage
             FROM public_chunks pc
             CROSS JOIN q
             CROSS JOIN total
             WHERE pc.tsv @@ q.query
             ORDER BY coverage DESC, rank DESC, pc.corpus_id, pc.id
             LIMIT 30`,
            [indexVersion, matchTokens],
          );

    const vectorPromise = vectorLiteral
      ? dbQuery<DbChunkRow>(
          `SELECT c.id, c.corpus_id, c.page_id, coalesce(ip.title, p.title) AS title, p.canonical_url, coalesce(ip.content_type, p.content_type) AS content_type, c.text,
                  c.heading_path, c.anchor, coalesce(ip.verified_at, p.last_seen_at) AS last_seen_at,
                  1 - (c.embedding <=> $2::vector) AS score
             FROM chunks c
             JOIN pages p ON p.id = c.page_id
             LEFT JOIN crawl_index_pages ip ON ip.index_version = c.index_version AND ip.page_id = c.page_id
            WHERE c.index_version = $1 AND c.embedding IS NOT NULL AND ${PUBLIC_PASSAGE}
              AND (c.embedding_model = $4 OR (NOT $3::boolean AND NOT $5::boolean AND c.embedding_model = $6))
              AND (NOT $3::boolean OR c.embedding <=> $2::vector <= 0.88)
            ORDER BY c.embedding <=> $2::vector, c.corpus_id, c.id
            LIMIT 30`,
          [
            indexVersion,
            vectorLiteral,
            live,
            embeddingModelId,
            usesMultilingualE5,
            ai.embeddings.name,
          ],
        )
      : Promise.resolve({ rows: [] as DbChunkRow[] });

    const [fts, vector] = await Promise.all([ftsPromise, vectorPromise]);
    if (!live && fts.rows.length === 0 && vector.rows.length === 0) return null;

    const fused = new Map<
      string,
      {
        row: DbChunkRow;
        coverage: number;
        ftsRank: number;
        ftsPos: number;
        vector: number;
        vectorPos: number;
      }
    >();

    fts.rows.forEach((row, rank) => {
      fused.set(row.id, {
        row,
        coverage: Math.max(0, Number(row.coverage ?? 0)),
        ftsRank: Math.max(0, Number(row.rank ?? 0)),
        ftsPos: rank,
        vector: 0,
        vectorPos: -1,
      });
    });
    vector.rows.forEach((row, rank) => {
      const vectorScore = Math.max(0, Number(row.score ?? 0));
      const existing = fused.get(row.id);
      if (existing) {
        existing.row =
          (existing.row.coverage ?? 0) >= (row.coverage ?? 0) ? existing.row : row;
        existing.vector = vectorScore;
        existing.vectorPos = rank;
      } else {
        fused.set(row.id, {
          row,
          coverage: 0,
          ftsRank: 0,
          ftsPos: -1,
          vector: vectorScore,
          vectorPos: rank,
        });
      }
    });

    const fusedEntries = [...fused.values()];
    const maxCoverage = Math.max(...fusedEntries.map((entry) => entry.coverage), 0);
    const maxFtsRank = Math.max(...fusedEntries.map((entry) => entry.ftsRank), 0);
    const maxVector = Math.max(...fusedEntries.map((entry) => entry.vector), 0);
    const maxRrf = Math.max(
      ...fusedEntries.map(
        (entry) =>
          (entry.ftsPos >= 0 ? 1 / (60 + entry.ftsPos + 1) : 0) +
          (entry.vectorPos >= 0 ? 1 / (60 + entry.vectorPos + 1) : 0),
      ),
      1e-9,
    );
    const hasSavings = matchTokens.some((token) => token === "saving" || token === "savings");
    const hasFees = matchTokens.some(
      (token) => token === "fee" || token === "charge" || token === "charges",
    );
    const wantsClosure =
      matchTokens.some(
        (token) =>
          token.startsWith("clos") || token === "band" || token === "bandh" || token === "cancel",
      ) || /बंद|bandh|clos/i.test(rawQuery);
    const hasFollowUpCue =
      /\b(?:that|this|these|those|its|baad|after)\b|(?:यह|वह|इस|उस|उसके|इसके|उसकी|इसकी|बाद)/iu.test(
        rawQuery,
      );

    const top = fusedEntries
      .map((entry) => {
        const lexical =
          maxCoverage > 0
            ? 0.8 * (entry.coverage / maxCoverage) +
              0.2 * (maxFtsRank > 0 ? entry.ftsRank / maxFtsRank : 0)
            : 0;
        const semantic = maxVector > 0 ? entry.vector / maxVector : 0;
        const rrf =
          ((entry.ftsPos >= 0 ? 1 / (60 + entry.ftsPos + 1) : 0) +
            (entry.vectorPos >= 0 ? 1 / (60 + entry.vectorPos + 1) : 0)) /
          maxRrf;
        let score =
          mode === "lexical-only"
            ? 0.88 * lexical + 0.12 * rrf
            : mode === "vector-only"
              ? 0.85 * semantic + 0.15 * rrf
              : 0.6 * lexical + 0.35 * Math.max(0, entry.vector) + 0.05 * rrf;
        const corpusId = entry.row.corpus_id ?? "";
        // A bare "charges on a savings account" question wants shortfall/card
        // charges, not the closure page, unless the user asked about closing
        // (or is following up on a fee). Same routing rule as the fallback.
        if (
          !wantsClosure &&
          !hasFollowUpCue &&
          hasSavings &&
          hasFees &&
          corpusId.startsWith("fees.")
        ) {
          score += corpusId === "fees.closure" ? -0.08 : 0.06;
        }
        return { ...entry, finalScore: clamp(score) };
      })
      .sort(
        (a, b) =>
          b.finalScore - a.finalScore ||
          b.vector - a.vector ||
          b.coverage - a.coverage ||
          (a.row.corpus_id ?? "").localeCompare(b.row.corpus_id ?? ""),
      )
      .slice(0, candidateLimit(limit, mode));

    const chunks: RetrievedChunk[] = [];
    const citations = new Map<string, Citation>();

    for (const entry of top) {
      const row = entry.row;
      const id = row.corpus_id ?? row.id;
      const citation: Citation = {
        id,
        title: `${row.title}${row.heading_path ? ` — ${row.heading_path}` : ""}`,
        url: `${row.canonical_url}${row.anchor ? `#${row.anchor}` : ""}`,
        snippet: row.text.slice(0, 240),
        lastVerified: (row.last_seen_at ?? new Date()).toISOString(),
        pageType: row.content_type,
      };
      citations.set(citation.id, citation);
      const corpusPage = pageForChunk(id);
      chunks.push({
        id,
        title: citation.title,
        url: citation.url,
        text: row.text,
        score: round(clamp(0.35 + 0.65 * entry.finalScore)),
        pageType: row.content_type,
        ...(corpusPage
          ? {
              localized: {
                hi: localizedSummary(corpusPage, "hi"),
                hinglish: localizedSummary(corpusPage, "hinglish"),
              },
            }
          : {}),
      });
    }

    const selected = await rankCandidates(rawQuery, matchTokens, chunks, limit, mode, strict);
    const facts = await loadDbFacts(
      indexVersion,
      selected.map((chunk) => chunk.id),
    );
    return {
      chunks: selected,
      candidateIds: chunks.map(({ id }) => id),
      citations: selectCitations(citations, selected),
      facts,
      live,
    };
  } catch (error) {
    if (strict) throw error;
    if (!warnedDb) {
      warnedDb = true;
      const message = error instanceof Error ? error.message : "unknown error";
      console.warn(`[retrieval] Postgres retrieval unavailable, using corpus: ${message}`);
    }
    return null;
  }
}

/**
 * Typed facts for the chunks that survived ranking. The corpus stays the
 * fallback so a degraded database never takes numbers away from the verifier.
 */
async function loadDbFacts(indexVersion: number, corpusChunkIds: string[]): Promise<CorpusFact[]> {
  if (corpusChunkIds.length === 0) return [];
  try {
    const result = await dbQuery<DbFactRow>(
      `SELECT f.corpus_id, f.product, f.attribute, f.value_text, f.value_num, f.unit,
              f.qualifier, f.effective_from,
              p.corpus_id AS page_corpus_id,
              c.corpus_id AS chunk_corpus_id
         FROM facts f
         JOIN pages p ON p.id = f.page_id
         JOIN chunks c ON c.id = f.chunk_id
        WHERE f.index_version = $1 AND c.corpus_id = ANY($2::text[]) AND ${PUBLIC_FACT}
        ORDER BY array_position($2::text[], c.corpus_id), f.confidence DESC, f.corpus_id, f.id`,
      [indexVersion, corpusChunkIds],
    );

    if (result.rows.length === 0) return [];

    return result.rows.map((row) => ({
      id: row.corpus_id ?? `${row.product}:${row.attribute}`,
      pageId: row.page_corpus_id ?? "",
      chunkId: row.chunk_corpus_id ?? "",
      product: row.product,
      attribute: row.attribute,
      value: row.value_text,
      valueNum: row.value_num === null ? undefined : Number(row.value_num),
      unit: row.unit ?? undefined,
      qualifier: row.qualifier ?? undefined,
      effectiveFrom: isoDate(row.effective_from),
    }));
  } catch {
    return [];
  }
}

function isoDate(value: Date | string | null): string | undefined {
  if (!value) return undefined;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function clamp(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Exported for the admin retrieval playground. */
export function retrievalDebug(
  rawQuery: string,
): Array<{ id: string; title: string; score: number; bm25: number }> {
  const normalized = normalizeQuery(rawQuery);
  const bm25Scores = scoreBm25(index, normalized.matchTokens);
  const max = Math.max(...bm25Scores, 1);
  return index.docs
    .map((doc, i) => ({
      id: doc.chunk.id,
      title: pageForChunk(doc.chunk.id)
        ? `${pageForChunk(doc.chunk.id)!.title} - ${doc.chunk.heading}`
        : doc.chunk.heading,
      score: round((bm25Scores[i] ?? 0) / max),
      bm25: round(bm25Scores[i] ?? 0),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);
}

export const CORPUS_PAGE_COUNT = CORPUS_PAGES.length;
