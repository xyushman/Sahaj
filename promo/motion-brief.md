# Sahaj — motion brief

**Film:** _Receipts, not promises._
**Length:** 30 seconds · 16:9 master, 9:16 cutdown · 30 fps
**Made for:** AUreka 2026 judges and a looping booth screen.

---

## 1. The one thing

Every AI demo asks for trust. Sahaj **earns it on screen**: the answer arrives with its source, its
numbers are checked, and when the corpus does not know, the product says so.

The film is not a feature tour. It is a proof: **watch the receipt appear.**

---

## 2. Visual system

| Token    | Value                 | Use                                       |
| -------- | --------------------- | ----------------------------------------- |
| Obsidian | `#06080F`             | Field. Everything enters out of black.    |
| Violet   | `#7C5CFF` → `#A78BFA` | Intelligence, retrieval, motion trails.   |
| Mint     | `#78E0B0`             | Verified state. The only "success" color. |
| Saffron  | `#F5B45A`             | Human handoff and caution.                |
| Rose     | `#F2879B`             | Refusal, never error-red.                 |
| Paper    | `#F4F5F0`             | Type. Never pure white.                   |

Type: **Instrument Serif** for statements, **Manrope** for product UI, **monospace** for evidence
(ids, percentages, latencies).

Texture: 2% grain, faint scanline on console surfaces, no glossy 3D. Light is evidence, not décor.

---

## 3. Motion grammar

1. **Evidence arrives from below.** Cards rise 24–40 px with a soft spring; nothing flies in from
   the sides.
2. **Numbers settle, then get checked.** A figure counts up, holds for 4 frames, and a mint check
   draws over it. Never check before the number lands.
3. **The camera is a reader.** Slow 1.02→1.00 pushes, no whip pans. The viewer should feel they are
   leaning into a document.
4. **Refusal is a beat, not a failure.** When "not found" lands, motion stops for 12 frames. The
   nearest official page then slides in — the product still helped.
5. **One idea per beat.** If two elements move for attention at once, cut one.

Easing: `cubic-bezier(0.16, 1, 0.3, 1)` for entrances; 120 ms linear for state changes; springs for
chips only.

---

## 4. Beat sheet

| Time      | Beat               | On screen                                                                | Motion                                                                            |
| --------- | ------------------ | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| 0:00–0:04 | Cold open          | Black. A single cursor blinks in a question field.                       | Cursor fade. Ambient low tone.                                                    |
| 0:04–0:08 | The promise        | **“Ask AU anything.”** → **“Get receipts.”**                             | Serif lines mask-reveal upward. Violet underline draws beneath “receipts.”        |
| 0:08–0:14 | The question       | Console: “What is the minimum average monthly balance?”                  | Type-on at 34 ms/char. Retrieval rail flickers: BM25, vector, RRF.                |
| 0:14–0:20 | The answer         | Answer text resolves. Four fact chips spring in, one per figure.         | Chips stagger 90 ms. Each chip’s number counts up; source id fades beneath.       |
| 0:20–0:24 | The proof          | Citation card + verification strip: **100% cited · 100% numeric match**. | Mint check draws. Monospace counters tick. Camera pushes 2%.                      |
| 0:24–0:28 | The integrity beat | “Annual locker fee at Patna?” → **“Not in the corpus.”** → nearest page. | 12-frame hold on the refusal. Saffron line, then the nearest official page rises. |
| 0:28–0:30 | End card           | **“Sahaj. Trust-first answers for AU Bank.”** Demo-snapshot disclaimer.  | Wordmark settles. All motion stops for the last 12 frames.                        |

---

## 5. Sound

- Sub-bass bed at −28 LUFS, no melody until 0:14.
- Type-on: soft mechanical ticks, low-passed.
- Verification: one clean, short chime (mint beat). Do not reuse it for the refusal.
- Refusal: the bed drops out for 300 ms, leaving room tone. The silence is the point.
- End card: single low piano note, tails under the disclaimer.

---

## 6. Copy deck

| Beat      | Copy                                                                            |
| --------- | ------------------------------------------------------------------------------- |
| Promise   | Ask AU anything. / Get receipts.                                                |
| Question  | What is the minimum average monthly balance?                                    |
| Proof     | 100% cited · 100% numeric match                                                 |
| Integrity | Cannot-find is a feature.                                                       |
| End       | Sahaj. Trust-first answers for AU Bank.                                         |
| Legal     | Demo snapshot. Illustrative figures. Not affiliated with AU Small Finance Bank. |

No superlatives. No “revolutionary.” No claim that the demo is the live bank site.

---

## 7. Deliverables

- `promo/` — Remotion scaffold for the 30 s master (`SahajPromo`).
- 9:16 cutdown — crop to the console, keep the verification strip and end card.
- Silent loop for booth — 0:08–0:24, no audio, 12 s.
- Captions burned in for EN; separate HI/Hinglish subtitle track.

---

## 8. Don’t

- Don’t show a fake bank balance or account screen. Sahaj has no account access.
- Don’t animate a number before its source is visible.
- Don’t use green for “AI success.” Green belongs to verification only.
- Don’t end on a logo alone. End on the product’s honesty.
