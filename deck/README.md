# Sahaj — idea-phase deck

**10 slides, 16:9, native PowerPoint geometry, no screenshots.**

Output: [`sahaj-idea-deck.pptx`](./sahaj-idea-deck.pptx)

```bash
cd deck
npm install
npm run build
```

`deck/` sits outside the pnpm workspace on purpose: the deck's build dependency
(`pptxgenjs`) never enters the app's dependency graph.

## Files

| File | Purpose |
| --- | --- |
| `build.mjs` | Creates the presentation, sets metadata/layout, renders all slides, writes the PPTX |
| `lib/theme.mjs` | Palette, type, and every layout primitive (`txt`, `runs`, `rect`, `arrow`, `header`, `footer`, `tag`, `bullets`, `notes`) |
| `slides/01-cover.mjs` | Cover + the problem (the 3,000-page stat) |
| `slides/02-idea.mjs` | One-sentence pitch + the answer-card mock |
| `slides/03-differentiators.mjs` | D1–D8 grid + explicit out-of-scope list |
| `slides/04-architecture.mjs` | Hand-laid architecture diagram: request loop + crawl loop |
| `slides/05-grounding.mjs` | Six-gate pipeline, claim JSON, verdict table |
| `slides/06-language.mjs` | Hinglish normalisation, three-script samples, voice path |
| `slides/07-security.mjs` | L0–L7 defence stack, threat table, honest limitations, RAI |
| `slides/08-bench.mjs` | Sahaj-Bench dataset, 12 metric targets, methodology |
| `slides/09-scale.mjs` | Capacity, latency budget, cost model, degradation ladder |
| `slides/10-roadmap.mjs` | Dec 5–20 Gantt, two tracks, gates, never-cut list |
| `scripts/check_encoding.py` | Post-build check for Unicode integrity and Devanagari font assignment |

## Design system

- **Canvas:** 13.333 × 7.5 in (16:9); 0.55 in margins.
- **Palette:** ink navy `#0B1220`, warm paper `#F7F4EC`, AU red `#C8102E`,
  gold `#A9761F`, teal `#0E6B6B`, steel blue `#2E5A8A`.
- **Type:** Segoe UI for body and data, Georgia for display/editorial lines,
  Consolas for metrics, payloads and URLs, Nirmala UI for Devanagari.
- **Rules:** no gradients, no emoji, no stock imagery; rules and whitespace do
  the work; every number either cites a source or is labelled illustrative.

## Content rules reflected in the deck

- Only public AU content; no PII, credentials, account access or transactions.
- No answer without a citation; the refusal state is a first-class outcome.
- Numbers come from the Fact Registry or cited text. Cost and latency figures
  that are modelled are labelled **illustrative** on the slide.
- The architecture diagram is editable: every box, arrow and label is a native
  PowerPoint shape.

## QA

```bash
python scripts/check_encoding.py
```

The builder has also been verified by opening the PPTX in PowerPoint and
checking that no text box crosses a slide edge or another text box, and that
all 10 slides export cleanly at 1920 × 1080.
