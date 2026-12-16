# Multilingual retrieval benchmarks

These runs used the curated corpus in local Postgres with pgvector. The expanded holdout
contains 36 cases, 12 per language. The benchmark reports recall as the mean fraction of
gold sources cited on cases with gold sources. Grounded answers cite at least one gold
source. Gold citation precision measures the share of cited sources labelled gold.

## Selected demo configuration

Use `EMBEDDING_PROVIDER=e5`, lexical reranking and the deterministic extractive chat
provider for the curated demo. Retrieval now uses translated banking terms alongside
the original query, emphasizes distinctive vocabulary and section headings, preserves
evidence for each part of a question, and limits prompt facts to the question's scope.

| Run | Cases | Verdict accuracy | Citation recall | Hindi recall | Grounded answers | Gold citation precision |
| --- | ----: | ---------------: | --------------: | -----------: | ---------------: | ----------------------: |
| E5 before quality changes | 360 | 96.9% | 91.4% | 85.0% | 87.8% | 30.5% |
| Final E5 demo configuration | 360 | 100.0% | 98.3% | 100.0% | 98.3% | 42.3% |
| Final E5 demo configuration | 36 | 100.0% | 100.0% | 100.0% | 100.0% | 44.4% |

English recall was 98.3% and Hinglish recall was 96.7% on the 360-case run. On the
same 360 cases, limiting the prompt facts raised gold citation precision from 33.3%
to 42.3% with 98.3% recall in both runs. The 36 cases were used for before-and-after
comparison, so the final score is a regression result on the existing holdout.
These scores measure verdicts and citation IDs on the curated snapshot. Answer prose
quality and live site coverage require separate evaluation.

## Sahaj-Bench v2

All runs below used mock chat and lexical reranking. The E5 trial rebuilt the index
with `intfloat/multilingual-e5-small`.

| Run | Cases | Verdict accuracy | Citation recall | Hindi recall | Grounded answers | Gold citation precision |
| --- | ----: | ---------------: | --------------: | -----------: | ---------------: | ----------------------: |
| Trace baseline | 360 | 96.9% | 83.1% | 74.2% | 82.5% | 28.0% |
| Hindi aliases and PDF extraction | 360 | 96.9% | 83.1% | 74.2% | 82.5% | 28.1% |
| Multilingual E5 trial | 360 | 96.9% | 91.7% | 85.0% | 87.8% | 30.7% |
| Evidence coverage with mock embeddings | 360 | 96.9% | 83.1% | 74.2% | 82.5% | 28.1% |
| Coverage-weighted fusion and follow-up scope | 360 | 100.0% | 100.0% | 100.0% | 100.0% | 44.7% |

The trace baseline lost two Hindi gold source occurrences before reranking, ten after
reranking and six between final retrieval and verified citations. With E5 these counts
were zero, six and four. The curated snapshot has pre-extracted PDF text. The regression
test exercises the new table and heading extraction on a PDF fixture. The coverage-weighted
run filters FTS input to corpus vocabulary, weights lexical candidates by IDF coverage,
fuses coverage with vector similarity and reciprocal rank, and carries the previous product
into elliptical follow-ups. It raises mock lexical recall on the 360 cases from 83.1% to
100.0% and gold citation precision from 28.1% to 44.7%.

## Frozen holdouts

| Configuration | Cases | Verdict accuracy | Citation recall | English recall | Hindi recall | Hinglish recall | Grounded answers | Gold citation precision | p95 latency |
| ------------- | ----: | ---------------: | --------------: | -------------: | -----------: | --------------: | ---------------: | ----------------------: | ----------: |
| Mock embeddings, lexical | 12 | 100.0% | 83.3% | 100.0% | 75.0% | 75.0% | 83.3% | 26.4% | 32 ms |
| Mock embeddings, FlashRank | 12 | 100.0% | 58.3% | 75.0% | 0.0% | 100.0% | 58.3% | 17.4% | 2,622 ms |
| E5, lexical | 12 | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 30.1% | 376 ms |
| Mock embeddings, lexical | 36 | 94.4% | 86.4% | 100.0% | 86.4% | 72.7% | 93.5% | 28.8% | 20 ms |
| Mock embeddings, FlashRank | 36 | 94.4% | 66.7% | 81.8% | 36.4% | 81.8% | 71.0% | 22.5% | 3,111 ms |
| E5, lexical | 36 | 94.4% | 93.9% | 100.0% | 100.0% | 81.8% | 100.0% | 31.7% | 37 ms |
| Coverage-weighted fusion, mock lexical | 12 | 100.0% | 75.0% | 75.0% | 100.0% | 50.0% | 75.0% | 33.3% | 81 ms |
| Coverage-weighted fusion, mock lexical | 36 | 100.0% | 90.9% | 90.9% | 100.0% | 81.8% | 90.9% | 41.9% | 45 ms |

The runs above used mock chat. FlashRank used `ms-marco-MultiBERT-L-12` and dropped
seven of the expanded holdout's Hindi gold source occurrences after they reached its
shortlist. The 360-case FlashRank attempt hit its original five-second deadline and
stopped. The 36-case run used a 15-second deadline and finished with zero case errors.
The application defaults to lexical reranking.

The coverage-weighted rows use the merged pipeline with mock embeddings and lexical
reranking. On the expanded holdout that lifts mock lexical recall from 86.4% to 90.9%
and verdict accuracy from 94.4% to 100.0%. On the original 12 cases recall moves from
83.3% to 75.0%: English 4/4 to 3/4, Hindi 3/4 to 4/4, Hinglish 3/4 to 2/4. The E5 rows
above predate the merge and were not re-measured, because the E5 weights are not
available in this workspace.

The two E5 misses on the expanded holdout were the Hinglish questions about
chequebook fees and home-loan processing fees. Both gold passages reached final
retrieval. Both turns returned `cannot_find`.

## Local generation

The same 36 cases with Ollama `qwen2.5:0.5b`, E5 embeddings and lexical reranking
produced these results.

| Cases | Verdict accuracy | Citation recall | English recall | Hindi recall | Hinglish recall | Grounded answers | Gold citation precision | p95 latency |
| ----: | ---------------: | --------------: | -------------: | -----------: | --------------: | ---------------: | ----------------------: | ----------: |
| 36 | 72.2% | 57.6% | 63.6% | 45.5% | 63.6% | 82.6% | 34.9% | 14,921 ms |

The system answered 23 cases, abstained on nine, handed off three and recorded one
generation timeout. The final retrieval set contained every gold passage, and 14 gold
source occurrences went uncited. An earlier attempt with `qwen3:4b` stopped on a
generation timeout before it could score the full holdout.

With the selected retrieval pipeline and schema-constrained citations,
`qwen2.5:0.5b` reached 83.3% verdict accuracy, 71.2% citation recall, 63.6% Hindi
recall and 88.9% grounded answers. Gold citation precision was 45.1%. It completed
all 36 cases with a 5.3-second p95. The `qwen3:4b` schema trial on an earlier
retrieval configuration reached 42.4% recall and recorded 16 timed-out cases.
The schema is opt-in and emits complete model answers in one batch. See the
[Ollama structured output documentation](https://docs.ollama.com/capabilities/structured-outputs).

Start E5 as described in the README and an Ollama server with `qwen2.5:0.5b`
installed. Run the frozen holdout with the default lexical reranker and a local
benchmark database.

```bash
export EMBEDDING_PROVIDER=openai OPENAI_API_KEY=local
export OPENAI_BASE_URL=http://127.0.0.1:8096/v1
export OPENAI_EMBEDDING_MODEL=intfloat/multilingual-e5-small EMBEDDING_TIMEOUT_MS=30000
export CHAT_PROVIDER=unsloth UNSLOTH_BASE_URL=http://127.0.0.1:11434/v1
export UNSLOTH_CHAT_MODEL=qwen2.5:0.5b UNSLOTH_MAX_TOKENS=260 LLM_TIMEOUT_MS=30000
BENCH_REPORT=/tmp/sahaj-local-heldout.json pnpm bench:extended --candidate --record-errors
```

For the schema-constrained run, set `EMBEDDING_PROVIDER=e5`,
`UNSLOTH_JSON_SCHEMA=true`, `UNSLOTH_MAX_TOKENS=200`, and `LLM_TIMEOUT_MS=22000`.
