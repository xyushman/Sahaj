# UI & User Flow — Sahaj (Task 5)

## 1. Experience modes (one component, three entry points)
1. **Chat launcher** (bubble/bar) → panel (desktop 380×620 popover; mobile full-screen sheet).
2. **Conversational search bar**: inline `<sahaj-search>` element embeddable in page header; typing shows instant results + "Ask Sahaj" CTA that expands into chat.
3. **Voice**: mic button in both; push-to-talk, waveform, editable transcript.

## 2. First-open state
- Greeting in detected locale; language toggle `EN | हिं | Hinglish` (auto-detect default).
- 6 **suggested questions** (config-driven, per language), e.g. "Which savings account is suitable for me?", "Documents needed to open an account", "Latest schedule of charges".
- Guided journey cards: **Find my account**, **Compare products**, **Understand a term**, **I'm stuck on a process**.
- Persistent notice: "AI assistant · Don't share OTP, PIN, CVV, card or account numbers."

## 3. Answer card anatomy
```
[ Answer text — short paragraphs / bullets, plain language ]
[ Key facts chips: "Min balance ₹X · as of <date>" (from Fact Registry) ]
[ Receipts ▸ 1 AU Savings Account — Fees (au.bank/…#fees) · verified 12 Dec ]   ← expandable w/ snippet
[ General-information chip ]                                  [ 👍 👎 Report wrong info ]
[ Follow-ups: "Senior citizen rates?"  "Compare with FD" ]    [ Explain simply ]  [ 🔊 ]
```
States: **streaming**, **answered**, **cannot-find** (amber: "I couldn't find this reliably" + nearest pages + contact/support link), **handoff** (blue card with official channel, reason), **refused** (neutral, brief), **degraded** ("Showing search results — assistant is busy"), **offline/error** (retry).

## 4. Guided journey spec (example: *Find my account*)
Step 1 "How do you mostly bank?" (branch / app) → Step 2 "Typical monthly balance?" (ranges) → Step 3 "Priority?" (interest / zero-balance / debit-card perks) → Result: comparison table of **published** attributes with receipts + "information, not advice" + official "Open account" link. Journeys are JSON in `config_versions` (editable by content team, no redeploy).

## 5. Comparison view
Two-to-three product columns, rows from Fact Registry (fees, min balance, interest, eligibility, documents); each cell clickable → receipt; mismatch/unavailable cell shows "Not found on site" (never blank-guess).

## 6. Accessibility (WCAG 2.2 AA)
Keyboard operable, focus trap in panel, `aria-live="polite"` for streamed answers, labelled controls, contrast ≥ 4.5:1, reduced-motion respect, 44 px touch targets, text scaling to 200%, screen-reader tested (NVDA/TalkBack), voice alternative to typing, simple-language toggle, Devanagari font fallback.

## 7. Widget engineering
- Loader `sahaj.js` (< 20 KB gz) async/defer; creates `<sahaj-widget>` (Lit/Preact + Shadow DOM, CSS variables). Panel code lazy-loaded on first open (`requestIdleCallback` prefetch).
- Install: 
  ```html
  <script async src="https://cdn.<domain>/sahaj/v1/sahaj.js" data-key="SITE_KEY"></script>
  ```
  or `npm i @sahaj/widget` → `import { mountSahaj } from '@sahaj/widget'; mountSahaj({ key, container })`.
- Config: branding, placement, languages, behaviour flags from `GET /v1/widget/config` (CDN cached, versioned) + local overrides via `data-*` attrs.
- Perf budget: no layout shift (fixed-position, reserved size), LCP/INP unaffected (Lighthouse delta ≤ 2 pts), no third-party calls except our API.
- Events API for host site analytics: `window.sahaj.on('answer', cb)`.
- Host-site safety: Shadow DOM, no global CSS/JS pollution, CSP-friendly (no inline eval), SRI hash published.

## 8. Admin console (React + shadcn/ui)
Pages: **Dashboard** (last successful crawl, next run, failures, volume, cost/interaction) · **Crawl** (trigger button with mode, run table, failed-jobs drill-down, retry) · **Content Health** (conflicts side-by-side diff with source snippets, stale list, duplicates) · **Gaps** (top unanswered, by language, "mark covered") · **Config** (draft → preview in live widget → publish → rollback, diff view) · **Keys & Origins** · **Eval** (latest benchmark, trend) · **Audit log**.

## 9. Core user flows
1. Ask → stream → receipts → follow-up (context kept; "new chat" button).
2. Voice → transcript edit → send.
3. Secure intent ("block my card") → handoff card (no generation).
4. Not found → amber card → nearest pages + support → logged to Gaps.
5. Admin: trigger crawl → watch status → see conflicts → resolve → publish config.
