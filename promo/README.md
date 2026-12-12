# Sahaj — promo film

The 30-second proof film for the Sahaj demo. Direction and copy live in
[`motion-brief.md`](./motion-brief.md); this folder is the working Remotion scaffold.

**Film:** _Receipts, not promises._ · 1920×1080 · 30 fps · 900 frames.

## Run

This folder is intentionally **outside** the pnpm workspace, so the app build never waits on
Remotion. Install and run it on its own:

```bash
cd promo
npm install
npm run dev        # Remotion Studio
npm run render     # out/sahaj-promo.mp4
npm run still      # out/sahaj-promo.png at the verification beat
```

`npm` is fine here; the root project stays on pnpm.

## Scenes

| Frames  | Scene    | What it proves                                            |
| ------- | -------- | --------------------------------------------------------- |
| 0–120   | Promise  | “Ask AU anything. Get receipts.”                          |
| 120–400 | Question | Type-on question, live retrieval trace                    |
| 400–660 | Proof    | Fact chips, citation card, 100% verification strip        |
| 660–840 | Refusal  | Unknown figure → nearest page, “Cannot-find is a feature” |
| 840–900 | End card | Wordmark, demo disclaimer                                 |

## Notes

- No external footage or audio is required; the scaffold is type and motion only.
- Copy is deliberately honest: demo snapshot, illustrative figures, no bank affiliation.
- Fonts fall back to system serif/sans/mono. For the final render, install Instrument Serif and
  Manrope locally or load them once in `src/index.ts`; do not depend on a network fetch mid-render.
- The vertical cutdown is a separate composition: crop to the console and keep the verification
  strip plus end card, per §7 of the brief.
