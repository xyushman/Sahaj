import { C } from "../lib/theme.mjs";

/** 10 — Dec 10–20 roadmap, two tracks, gates, roles. */
export default function slide10(T) {
  const s = T.slide();
  T.header(s, {
    num: "10",
    kicker: "PLAN",
    title: "From idea to demo: two tracks, no soft gates.",
    sub: "Prep 5–9 Dec; build 10–20 Dec. Every phase ships a demo-able increment; if a gate slips, we cut scope from the bottom — never from the trust core.",
    right: "DEC 10–20  ·  TWO BUILDERS",
  });

  /* ── left: gantt ─────────────────────────────────────────────────────── */

  const xStart = 1.55;
  const dayW = 0.375;
  const y0 = 2.05;
  const rowH = 0.6;
  const days = 16;

  // weekend shading (Dec 5 2026 is a Saturday)
  const weekends = [
    [0, 2], [7, 9], [14, 16],
  ];
  weekends.forEach(([a, b]) => {
    T.rect(s, xStart + a * dayW, 2.02, (b - a) * dayW, 4.24, {
      fill: C.paper2, line: null,
    });
  });

  // day grid
  for (let d = 0; d <= days; d++) {
    const x = xStart + d * dayW;
    T.vline(s, x, 1.99, 4.27, d % 5 === 0 ? C.line : C.lineSoft, d % 5 === 0 ? 0.6 : 0.35);
  }

  T.txt(s, "DEC", 0.55, 1.85, 0.4, 0.14, {
    size: 5.6, bold: true, color: C.muted, tracking: 1.2,
  });
  [0, 5, 10, 15].forEach((d) => {
    T.txt(s, String(5 + d), xStart + d * dayW - 0.12, 1.85, 0.24, 0.14, {
      size: 5.8, mono: true, color: C.muted, align: "center",
    });
  });

  const phases = [
    ["P0", "PREP", 0, 5, C.gold, "Deck submitted · dataset v0 · contract locked"],
    ["P1", "CONTRACTS", 5, 6, C.ink, "docker compose up · widget ↔ mock · contract test green"],
    ["P2", "SLICE", 6, 8, C.ink, "10 cited answers end-to-end · all UI states render"],
    ["P3", "TRUST CORE", 8, 11, C.red, "bench v1 ≥200 · cannot-find, handoff, injection all correct"],
    ["P4", "SURFACES", 11, 13, C.ink, "demo beats 1–4 · embed + rollback under 1 minute"],
    ["P5", "PROOF", 13, 15, C.teal, "9 demo beats · 360-case bench · 500-VU load · report"],
    ["P6", "FREEZE", 15, 16, C.gold, "submitted before 23:59 IST · LLM-on and search-only both work"],
  ];

  phases.forEach(([id, name, a, b, color, gate], i) => {
    const y = y0 + i * rowH;
    const x = xStart + a * dayW;
    const w = (b - a) * dayW;

    T.txt(s, id, 0.55, y + 0.02, 0.3, 0.14, {
      size: 5.6, mono: true, bold: true, color: C.red,
    });
    T.txt(s, name, 0.55, y + 0.16, 0.92, 0.16, {
      size: 6.1, bold: true, color: C.ink, tracking: 0.5,
    });

    T.rect(s, x, y + 0.12, w, 0.2, { fill: color, line: null });
    if (w >= 0.62) {
      T.txt(s, name, x, y + 0.155, w, 0.12, {
        size: 5.2, bold: true, color: C.paper, align: "center", tracking: 0.4,
      });
    }

    T.runs(
      s,
      [
        { t: "GATE  ", size: 5.5, bold: true, color: C.red, tracking: 0.8 },
        { t: gate, size: 5.7, color: C.muted },
      ],
      1.55, y + 0.37, 6.0, 0.18,
      { size: 5.7 },
    );
  });

  T.txt(s, "Both tracks run in every phase. A gate is a demo, not a status update.", 0.55, 6.32, 7.0, 0.18, {
    size: 7.0, italic: true, color: C.muted,
  });

  /* ── right: tracks, non-negotiables, deadline ────────────────────────── */

  T.txt(s, "TWO TRACKS, NO IDLE TIME", 7.95, 1.82, 3.4, 0.18, {
    size: 6.8, bold: true, color: C.red, tracking: 2.0,
  });

  T.txt(s, "TRACK A", 7.95, 2.06, 1.2, 0.14, {
    size: 5.6, bold: true, color: C.red, tracking: 1.4,
  });
  T.txt(s, "Trust Core", 7.95, 2.22, 2.2, 0.24, {
    size: 11.8, bold: true, color: C.ink,
  });
  T.txt(s, "API + data model · crawler / indexer · retrieval · verifier · Fact Registry · Redis + rate limits · AWS + CI", 7.95, 2.5, 4.82, 0.46, {
    size: 6.6, color: C.text, lh: 1.1,
  });

  T.txt(s, "TRACK B", 7.95, 3.08, 1.2, 0.14, {
    size: 5.6, bold: true, color: C.teal, tracking: 1.4,
  });
  T.txt(s, "Experience & Assurance", 7.95, 3.24, 3.6, 0.24, {
    size: 11.8, bold: true, color: C.ink,
  });
  T.txt(s, "Widget + admin · guard + red-team · Sahaj-Bench · journeys · embed · k6 + Lighthouse · benchmark report", 7.95, 3.52, 4.82, 0.46, {
    size: 6.6, color: C.text, lh: 1.1,
  });

  T.rect(s, 7.95, 4.18, 4.82, 1.12, { fill: C.redSoft, line: null });
  T.txt(s, "NEVER CUT", 8.09, 4.27, 1.4, 0.14, {
    size: 5.8, bold: true, color: C.redDark, tracking: 1.6,
  });
  T.txt(
    s,
    "Receipts  ·  verifier + numeric check  ·  cannot-find  ·  secure handoff  ·  injection guard  ·  embed  ·  rollback  ·  bench evidence",
    8.09, 4.45, 4.54, 0.48,
    { size: 6.8, bold: true, color: C.redDark, lh: 1.15 },
  );
  T.txt(s, "Cut ladder: voice → autocomplete → journeys (keep one) → comparison → semantic cache → admin conflicts UI.", 8.09, 4.98, 4.54, 0.26, {
    size: 5.9, italic: true, color: C.redDark, lh: 1.02,
  });

  T.txt(s, "HARD DEADLINE", 7.95, 5.52, 2.0, 0.14, {
    size: 5.6, bold: true, color: C.muted, tracking: 1.4,
  });
  T.txt(s, "Dec 20", 7.95, 5.68, 1.8, 0.46, {
    size: 25, serif: true, color: C.ink, tracking: -0.5,
  });
  T.txt(s, "23:59 IST", 9.55, 5.78, 1.4, 0.2, {
    size: 8.2, bold: true, color: C.red, tracking: 0.8,
  });
  T.txt(s, "Feature freeze · tag · runbook · demo video backup", 7.95, 6.14, 4.6, 0.18, {
    size: 6.5, color: C.muted,
  });

  /* ── closing strip ───────────────────────────────────────────────────── */

  T.rect(s, 0.55, 6.58, 12.233, 0.3, { fill: C.ink, line: null });
  T.txt(s, "Correctness is the feature. Everything else is distribution.", 0.7, 6.65, 8.2, 0.16, {
    size: 8.4, serif: true, italic: true, color: C.paper,
  });
  T.txt(s, "Sahaj — ask AU anything, with receipts.", 9.0, 6.66, 3.65, 0.15, {
    size: 6.6, bold: true, color: C.gold, align: "right", tracking: 0.4,
  });

  T.footer(s, { num: 10 });

  T.notes(
    s,
    `CLOSE ON EXECUTION, NOT ASPIRATION.
• The plan is dated and parallel: Track A owns the trust core (API, data, crawler, retrieval, verifier, Fact Registry, infra); Track B owns the experience and assurance (widget, admin, guard, benchmark, journeys, embed, report).
• A gate in every phase, each a demo: prep and contract lock; contracts and mock streaming; 10 cited answers end-to-end; bench v1 and injection refusal; demo beats 1–4 with rollback under a minute; all nine beats plus load and report; freeze and submit.
• The cut ladder is pre-agreed. If a phase slips, cut voice, then autocomplete, then journeys down to one, then comparison, then semantic cache, then the admin conflicts UI. Never cut receipts, verification, cannot-find, handoff, injection guard, embed, rollback or bench evidence.
• The deadline is real: Dec 20, 23:59 IST. The final gate includes both LLM-on and search-only operation, so the demo survives a throttled model.
• Nine demo beats, in order: script-tag embed on a mock AU page; Hinglish voice → cited answer with fact chips; multi-page comparison; “block my card” → secure handoff; injection → refused and logged; not-on-site → cannot-find plus nearest pages; admin crawl → conflict → resolve → publish → rollback; benchmark dashboard plus load chart; cost per interaction.
• End on the closing line: correctness is the feature; everything else is distribution.`,
  );
}
