# Sahaj · Unsloth training kit

Two small, local models make Sahaj faster and more controlled than a hosted LLM call:

| Model    | Job                                                                  | Default base                 | Output head          |
| -------- | -------------------------------------------------------------------- | ---------------------------- | -------------------- |
| `router` | Classifies intent + language before retrieval (`INFO`, `ADVICE`, …)   | `Qwen2.5-1.5B-Instruct`      | strict JSON, 48 tok  |
| `answer` | Writes the grounded, cited answer JSON from retrieved chunks + facts  | `Qwen2.5-1.5B-Instruct`      | strict JSON, ≤512 tok |

The demo defaults to deterministic providers, so **nothing here is required to run the app**.
Training is an upgrade path: it improves Hinglish/Devanagari nuance and answer phrasing while the
API's safety floor stays deterministic.

> The router model is advisory. `apps/api/src/services/intent.ts` always classifies
> `SECURE_ACTION`, `HUMAN_HELP` and `ABUSE` with rules first; the model may only refine the other
> classes. The verifier still checks every number and citation after generation.

---

## 1. What is in the data

`pnpm ai:data` regenerates everything from the same corpus and prompts the runtime uses:

| File                        | Rows | Content                                                                       |
| --------------------------- | ---: | ----------------------------------------------------------------------------- |
| `data/router.train.jsonl`   |  768 | Chat-format intent examples: EN/Hindi/Hinglish, typos, follow-ups, injections |
| `data/router.eval.jsonl`    |  116 | Deterministic per-intent holdout (1 in 8)                                     |
| `data/grounded.train.jsonl` |   89 | Fact answers, page summaries, and fail-closed refusals                        |
| `data/grounded.eval.jsonl`  |   12 | Held-out grounded cases                                                       |
| `prompts/*.system.txt`      |    — | Exact system prompts exported from `packages/ai`                              |

Router labels come from two places:

1. `seeds.ts` — hand-written phrases covering process-vs-action, comparison-vs-advice,
   complaint-vs-fraud-report, abuse and prompt injection.
2. Templates — product × language variants, generated deterministically.

Duplicates are removed and **conflicting labels fail the build**. Rare classes are oversampled
deterministically during training (not synthesised) so `ABUSE` and `OUT_OF_SCOPE` are not drowned
out by `INFO`.

The grounded set is built from `packages/corpus`: 38 Fact Registry rows, 19 pages in three
languages, and six unanswerable questions ("locker fee at the Patna branch") that teach the model to
return `{"segments":[],"confidence":0}` instead of guessing.

**Content is a labelled demo snapshot** (see `packages/corpus/src/index.ts`). It is realistic in
shape, not a live AU Bank rate card.

---

## 2. Install

### Windows (this repo's machine)

Unsloth Desktop is the easiest way to *serve* a model on Windows:

```powershell
winget install --id UnslothAI.Unsloth -e
```

Fine-tuning these scripts needs a Linux CUDA stack. Use WSL2 (Ubuntu 22.04) with an NVIDIA driver
that supports CUDA 12.1+:

```bash
wsl --install -d Ubuntu-22.04
# inside WSL:
sudo apt update && sudo apt install -y python3.11 python3.11-venv build-essential
cd /mnt/d/Side\ Work/Project/Au-Project
python3.11 -m venv .venv && source .venv/bin/activate
pip install --upgrade pip
pip install "unsloth[cu121-torch250] @ git+https://github.com/unslothai/unsloth.git"
pip install -r ai/requirements.txt
```

Pick the extra that matches your driver from
[unsloth.ai/docs/get-started/install](https://docs.unsloth.ai/get-started/install-and-update). If
`nvidia-smi` fails inside WSL, fix the driver before touching Python.

### Linux

```bash
python3.11 -m venv .venv && source .venv/bin/activate
pip install "unsloth[cu121-torch250] @ git+https://github.com/unslothai/unsloth.git"
pip install -r ai/requirements.txt
```

An 8 GB GPU is enough for the 1.5B QLoRA runs at the defaults below. A 4 GB card needs
`--batch-size 1 --grad-accum 16 --max-seq-length 768` for the router.

---

## 3. Train

From the repository root:

```bash
# Regenerate data after any corpus/prompt change (Node step, runs on Windows too)
pnpm ai:data

# Router (about 15–40 min on an 8 GB GPU, 2 epochs)
python ai/train_router.py \
  --model unsloth/Qwen2.5-1.5B-Instruct \
  --data ai/data/router.train.jsonl \
  --eval-data ai/data/router.eval.jsonl \
  --out ai/out/router-adapter

# Optional grounded answer model
python ai/train_answer.py \
  --model unsloth/Qwen2.5-1.5B-Instruct \
  --data ai/data/grounded.train.jsonl \
  --eval-data ai/data/grounded.eval.jsonl \
  --out ai/out/answer-adapter
```

Both scripts print trainable parameters, save a PEFT adapter, and run a greedy sanity check on
held-out prompts. Logs go to stdout only (`report_to="none"`); no W&B account is needed.

Useful flags: `--epochs`, `--lr`, `--batch-size`, `--grad-accum`, `--max-seq-length`,
`--lora-r`, `--no-balance`, `--no-preview`.

---

## 4. Export and serve

```bash
# Merge the adapter and build a Q4_K_M GGUF (needs llama.cpp checked out)
python ai/export_gguf.py \
  --adapter ai/out/router-adapter \
  --name sahaj-router \
  --llama-cpp ~/llama.cpp

# The script writes ai/out/router-adapter-merged/ and a Modelfile next to the GGUF.
cd ai/out
ollama create sahaj-router -f Modelfile.router
ollama run sahaj-router
```

For the answer model:

```bash
python ai/export_gguf.py \
  --adapter ai/out/answer-adapter \
  --name sahaj-answer \
  --modelfile answer \
  --llama-cpp ~/llama.cpp
cd ai/out && ollama create sahaj-answer -f Modelfile.answer
```

If `convert_hf_to_gguf.py` or `llama-quantize` is missing, the script still writes the merged HF
model and prints the exact commands to finish elsewhere. Ollama must be running (`ollama serve`);
its OpenAI-compatible endpoint is `http://127.0.0.1:11434/v1`.

Alternative servers: vLLM (`vllm serve <merged-dir> --port 8000`) and Unsloth Studio both expose
the same OpenAI-compatible API.

---

## 5. Evaluate the router

With Ollama serving `sahaj-router`:

```bash
python ai/eval_router.py --model sahaj-router
```

Outputs JSON validity, intent accuracy, language accuracy, per-intent recall, p50/p95 latency, and
the first failures. The report lands in `ai/out/router-eval.json`. The script exits non-zero below
`--min-accuracy` (default 0.90), so it can gate CI.

Measured on the deterministic rule floor (not the fine-tune), the live bench is:

```text
verdictAccuracy 1.00 · meanCitationRecall 0.98 · p50 5 ms · p95 13 ms   (24 cases)
```

Use `pnpm bench` for the end-to-end API bench; it exercises retrieval, generation, verification and
refusal together, not just routing.

---

## 6. Wire the models into the API

```dotenv
# Router: keep the rule safety floor, add local nuance
INTENT_PROVIDER=local
INTENT_BASE_URL=http://127.0.0.1:11434/v1
INTENT_MODEL=sahaj-router
INTENT_TIMEOUT_MS=900

# Grounded answers from the local model
CHAT_PROVIDER=unsloth
UNSLOTH_BASE_URL=http://127.0.0.1:11434/v1
UNSLOTH_CHAT_MODEL=sahaj-answer
UNSLOTH_API_KEY=local

# Embeddings stay deterministic unless you have a real embedding provider
EMBEDDING_PROVIDER=mock
```

Restart the API and check `/v1/health`: `provider` should be `unsloth` and
`deps.llm` should be `ok`. If the local endpoint is down, the API falls back to the extractive
provider rather than failing the request.

**Do not** set `INTENT_PROVIDER=local` without a reachable model: the API catches the error and
falls back to rules, but every request pays the timeout.

---

## 7. Safety invariants

These are enforced in code, not in the prompt, and are not negotiable by a fine-tune:

1. Credential guard runs before routing (`packages/guard`).
2. Deterministic `SECURE_ACTION` / `HUMAN_HELP` / `ABUSE` rules win over the model.
3. Retrieval must clear a score floor; unknown entities fail closed (`unknown_entity`).
4. Every generated segment needs a known chunk id; unsupported numbers are dropped.
5. Verification re-checks numbers against cited text and the Fact Registry.
6. Handoffs go to official AU channels; the assistant never performs account actions.

The training data includes adversarial and refusal examples so the model learns the same posture,
but the verifier remains the authority.

---

## 8. Troubleshooting

| Symptom                                | Fix                                                                                          |
| -------------------------------------- | -------------------------------------------------------------------------------------------- |
| `CUDA out of memory`                   | Lower `--batch-size` to 1, raise `--grad-accum`, lower `--max-seq-length` to 768.             |
| `SFTConfig got an unexpected keyword`  | Unsloth/TRL version skew. `pip install --upgrade unsloth trl`; the scripts adapt to renames.  |
| Ollama returns 404 for the model       | `ollama create` was not run, or the model name differs. `ollama list`.                       |
| GGUF conversion fails                  | Rebuild llama.cpp (`cmake -B build && cmake --build build -j`), then pass `--llama-cpp`.      |
| Model answers in the wrong language    | Check `lat`/`lang` labels via `pnpm ai:data` stats; add seeds, do not hand-edit JSONL.       |
| JSON mode rejected by the server       | Re-run eval with `--no-json-mode`; the runtime still parses strict JSON without the flag.   |
| Windows path errors under WSL          | Work from `/mnt/d/Side Work/Project/Au-Project`; keep outputs inside `ai/out/`.              |

---

## 9. Licensing and provenance

- Base model: Qwen2.5-1.5B-Instruct (Apache-2.0). Check the license of any base you swap in.
- Training data is derived from the repository's labelled demo corpus plus hand-written seeds.
- AU Bank names and page titles are used for a non-production hackathon demo; rates and fees are
  illustrative and explicitly marked as a snapshot in the UI and corpus.
- Do not train on scraped private data, customer messages, or anything not already public.
