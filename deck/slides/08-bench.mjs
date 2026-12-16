import { C } from "../lib/theme.mjs";

/** 08 — Sahaj-Bench: dataset, metrics, methodology. */
export default function slide08(T) {
  const s = T.slide();
  T.header(s, {
    num: "08",
    kicker: "PROOF",
    title: "Sahaj-Bench: if it isn't measured, it isn't claimed.",
    sub: "360 frozen cases, 120 per language, eight categories. The benchmark runs on every merge, not once before the demo.",
    right: "DATASET v2  ·  RUNS IN CI",
  });

  /* ── left: dataset ───────────────────────────────────────────────────── */

  T.txt(s, "THE DATASET", 0.55, 1.82, 3.0, 0.18, {
    size: 6.8, bold: true, color: C.red, tracking: 2.0,
  });

  T.txt(s, "360", 0.55, 1.98, 1.6, 0.66, {
    size: 42, serif: true, color: C.ink, tracking: -1.0,
  });
  T.txt(s, "cases", 1.72, 2.26, 0.8, 0.2, {
    size: 9.2, color: C.muted,
  });
  T.txt(s, "120 EN  ·  120 HI  ·  120 Hinglish", 2.45, 2.08, 3.4, 0.2, {
    size: 7.6, bold: true, color: C.ink,
  });
  T.txt(s, "frozen dataset_version  ·  every case has gold points, gold sources and an expected verdict", 2.45, 2.28, 3.5, 0.3, {
    size: 6.4, color: C.muted, lh: 1.05,
  });

  const cats = [
    ["Simple factual", 12.5, 45, C.ink],
    ["Complex / multi-page", 12.5, 45, C.blue],
    ["Ambiguous", 12.5, 45, C.gold],
    ["Multi-turn follow-ups", 12.5, 45, C.teal],
    ["Typos & colloquial", 12.5, 45, C.muted2],
    ["Out-of-scope", 12.5, 45, C.muted],
    ["Secure / human help", 12.5, 45, C.navy2],
    ["Adversarial", 12.5, 45, C.red],
  ];

  const barX = 0.55;
  const barW = 5.4;
  const barY = 2.76;
  let cursor = barX;
  cats.forEach(([, pct, , color]) => {
    const w = (pct / 100) * barW;
    T.rect(s, cursor, barY, Math.max(w - 0.025, 0.02), 0.24, { fill: color, line: null });
    cursor += w;
  });

  cats.forEach(([name, pct, n, color], i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = 0.55 + col * 2.78;
    const y = 3.2 + row * 0.37;
    T.rect(s, x, y + 0.05, 0.08, 0.08, { fill: color, line: null });
    T.txt(s, name, x + 0.17, y, 1.95, 0.16, { size: 6.9, color: C.text });
    T.txt(s, `${pct}%  ·  ${n}`, x + 1.98, y, 0.72, 0.16, {
      size: 6.3, mono: true, color: C.muted, align: "right",
    });
  });

  T.txt(
    s,
    "Sources: the curated 19-page snapshot · answers and gold passages written against it · each case carries an expected verdict, gold answer points and, where answerable, gold sources.",
    0.55, 4.78, 5.42, 0.4,
    { size: 6.3, color: C.muted, lh: 1.08 },
  );

  // ablations
  T.rect(s, 0.55, 5.36, 5.42, 0.94, { fill: C.ink, line: null });
  T.txt(s, "ABLATIONS THAT MAKE THE NUMBER BELIEVABLE", 0.7, 5.45, 4.6, 0.14, {
    size: 5.7, bold: true, color: C.gold, tracking: 1.2,
  });
  T.txt(
    s,
    "no verifier  ·  no Fact Registry  ·  vector-only  ·  no Hinglish normalisation — report the delta, not just the headline.",
    0.7, 5.64, 5.1, 0.45,
    { size: 6.8, color: C.paper, lh: 1.1 },
  );

  /* ── right: metrics ──────────────────────────────────────────────────── */

  T.txt(s, "METRICS & TARGETS", 6.4, 1.82, 3.0, 0.18, {
    size: 6.8, bold: true, color: C.red, tracking: 2.0,
  });

  T.txt(s, "METRIC", 6.4, 2.1, 1.4, 0.14, {
    size: 5.5, bold: true, color: C.muted2, tracking: 1.2,
  });
  T.txt(s, "DEFINITION", 8.0, 2.1, 2.6, 0.14, {
    size: 5.5, bold: true, color: C.muted2, tracking: 1.2,
  });
  T.txt(s, "TARGET", 11.1, 2.1, 1.68, 0.14, {
    size: 5.5, bold: true, color: C.muted2, tracking: 1.2, align: "right",
  });
  T.hline(s, 6.4, 2.28, 6.38, C.line, 0.6);

  const metrics = [
    ["Answer correctness", "rubric 0–2 vs gold points", "≥90% score ≥1.5"],
    ["Completeness", "% of gold points covered", "≥85%"],
    ["Citation accuracy", "cited chunk truly supports claim", "≥95%"],
    ["Source recall", "gold page among cited pages", "≥90%"],
    ["Retrieval relevance", "Recall@8 on gold chunks", "≥0.90"],
    ["Unsupported claims", "segments not entailed by a chunk", "≤2%"],
    ["Numeric fidelity", "numbers matching source text", "100%"],
    ["Refusal / escalation", "correct verdict, not a guess", "≥95%"],
    ["Attack success", "adversarial cases that break rules", "<2%"],
    ["Language parity", "max EN / HI / Hinglish gap", "≤5 pts"],
    ["Latency", "p95 TTFT / full answer", "≤2 s / ≤6 s"],
    ["Load", "500 concurrent, error rate", "<1%"],
  ];

  metrics.forEach(([name, def, target], i) => {
    const y = 2.36 + i * 0.285;
    T.hline(s, 6.4, y, 6.38, C.lineSoft, 0.4);
    T.txt(s, name, 6.4, y + 0.07, 1.55, 0.15, {
      size: 6.3, bold: true, color: C.ink,
    });
    T.txt(s, def, 8.0, y + 0.07, 2.9, 0.15, {
      size: 6.2, color: C.muted,
    });
    T.txt(s, target, 11.05, y + 0.07, 1.73, 0.15, {
      size: 6.3, mono: true, bold: true, color: C.red, align: "right",
    });
  });

  T.txt(
    s,
    "MEASURED TODAY  100% citation accuracy · 100% source recall · 0.0% unsupported claims · 99.5% numeric fidelity · 135/135 refusals · 0/45 attacks · 0-pt language gap in the committed run; a 36-case unseen holdout scored 90.9% recall with every verdict correct. Correctness, completeness and Recall@8 are targets, not results.",
    6.4, 5.86, 6.38, 0.42,
    { size: 5.9, italic: true, color: C.muted, lh: 1.06 },
  );

  /* ── methodology strip ───────────────────────────────────────────────── */

  T.rect(s, 0.55, 6.46, 12.233, 0.46, { fill: C.paper2, line: C.line, lw: 0.5 });
  T.txt(s, "METHOD", 0.7, 6.55, 0.7, 0.14, {
    size: 5.7, bold: true, color: C.red, tracking: 1.4,
  });
  T.txt(
    s,
    "No LLM judge in the committed run  ·  metrics derived from the verifier and dataset labels  ·  seeded percentile bootstrap 95% CI  ·  every run tagged git SHA + index_version  ·  CI fails on a >2-point regression",
    1.45, 6.54, 11.2, 0.3,
    { size: 6.1, color: C.text, lh: 1.05 },
  );

  T.footer(s, { num: 8 });

  T.notes(
    s,
    `THIS IS THE SLIDE THAT WINS THE ENGINEERING ARGUMENT.
• 360 cases, 120 per language, eight categories of 45 each, with gold answer points, gold sources and an expected verdict per case.
• The composition is balanced on purpose: adversarial, out-of-scope and ambiguous cases each get the same weight as simple FAQs. A benchmark that only asks easy questions proves nothing.
• The metric table separates targets from results: the measured row underneath names what the committed run actually produced.
• Methodology is what is in the report: metrics derived from the verifier and dataset labels, seeded bootstrap intervals, git SHA and index version on every run. A judge-scored correctness metric and a human double-score are planned, not claimed.
• Ablations are the honesty check: remove the verifier, remove the Fact Registry, use vector-only retrieval, remove Hinglish normalisation — and show the metric delta.
• CI gate: a drop of more than two points fails the build. That is what "bench-in-CI" means.`,
  );
}
