# Multilingual retrieval benchmarks

These runs used the curated corpus in local Postgres with pgvector. The expanded holdout
contains 36 cases, 12 per language. The benchmark reports recall as the mean fraction of
gold sources cited on cases with gold sources. Grounded answers cite at least one gold
source. Gold citation precision measures the share of cited sources labelled gold.

## Sahaj-Bench v2

All runs below used mock chat and lexical reranking. The E5 trial rebuilt the index
with `intfloat/multilingual-e5-small`.

| Run | Cases | Verdict accuracy | Citation recall | Hindi recall | Grounded answers | Gold citation precision |
| --- | ----: | ---------------: | --------------: | -----------: | ---------------: | ----------------------: |
| Trace baseline | 360 | 96.9% | 83.1% | 74.2% | 82.5% | 28.0% |
| Hindi aliases and PDF extraction | 360 | 96.9% | 83.1% | 74.2% | 82.5% | 28.1% |
| Multilingual E5 trial | 360 | 96.9% | 91.7% | 85.0% | 87.8% | 30.7% |
| Evidence coverage with mock embeddings | 360 | 96.9% | 83.1% | 74.2% | 82.5% | 28.1% |

The trace baseline lost two Hindi gold source occurrences before reranking, ten after
reranking and six between final retrieval and verified citations. With E5 these counts
were zero, six and four. The curated snapshot has pre-extracted PDF text. The regression
test exercises the new table and heading extraction on a PDF fixture.

## Frozen holdouts

| Configuration | Cases | Verdict accuracy | Citation recall | English recall | Hindi recall | Hinglish recall | Grounded answers | Gold citation precision | p95 latency |
| ------------- | ----: | ---------------: | --------------: | -------------: | -----------: | --------------: | ---------------: | ----------------------: | ----------: |
| Mock embeddings, lexical | 12 | 100.0% | 83.3% | 100.0% | 75.0% | 75.0% | 83.3% | 26.4% | 32 ms |
| Mock embeddings, FlashRank | 12 | 100.0% | 58.3% | 75.0% | 0.0% | 100.0% | 58.3% | 17.4% | 2,622 ms |
| E5, lexical | 12 | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 30.1% | 376 ms |
| Mock embeddings, lexical | 36 | 94.4% | 86.4% | 100.0% | 86.4% | 72.7% | 93.5% | 28.8% | 20 ms |
| Mock embeddings, FlashRank | 36 | 94.4% | 66.7% | 81.8% | 36.4% | 81.8% | 71.0% | 22.5% | 3,111 ms |
| E5, lexical | 36 | 94.4% | 93.9% | 100.0% | 100.0% | 81.8% | 100.0% | 31.7% | 37 ms |

The runs above used mock chat. FlashRank used `ms-marco-MultiBERT-L-12` and dropped
seven of the expanded holdout's Hindi gold source occurrences after they reached its
shortlist. The 360-case FlashRank attempt hit its original five-second deadline and
stopped. The 36-case run used a 15-second deadline and finished with zero case errors.
The application defaults to lexical reranking.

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
