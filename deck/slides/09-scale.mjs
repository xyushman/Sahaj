import { C } from "../lib/theme.mjs";

/** 09 — Scale, latency and cost. */
export default function slide09(T) {
  const s = T.slide();
  T.header(s, {
    num: "09",
    kicker: "SCALE & COST",
    title: "The bottleneck is tokens, not storage.",
    sub: "30,000 chunks fit in ~120 MB. The hard parts are LLM throughput, latency and cost per interaction.",
    right: "100K SESSIONS / DAY  ·  ~50 PEAK QPS",
  });

  /* ── left: capacity ──────────────────────────────────────────────────── */

  T.txt(s, "CAPACITY, BACK OF THE ENVELOPE", 0.55, 1.82, 4.2, 0.18, {
    size: 6.8, bold: true, color: C.red, tracking: 2.0,
  });

  const cap = [
    ["Chat sessions / day", "100,000"],
    ["Turns / day", "400,000  ·  4 per session"],
    ["Average QPS", "≈ 4.6"],
    ["Peak QPS", "≈ 50  ·  10× spike"],
    ["Concurrent SSE streams", "≈ 500 at peak"],
    ["Tokens / turn", "~3,000 in  +  ~300 out"],
    ["Chunks", "3,000 pages × ~10  →  30k"],
    ["Vector storage", "30k × 1024-d  ≈  120 MB"],
    ["Raw snapshots", "~600 MB / day in S3"],
    ["Semantic cache hit target", "30–40%  ·  FAQ-heavy traffic"],
  ];

  cap.forEach(([label, value], i) => {
    const y = 2.08 + i * 0.37;
    T.hline(s, 0.55, y, 5.4, C.lineSoft, 0.5);
    T.txt(s, label, 0.55, y + 0.1, 2.3, 0.15, { size: 6.6, color: C.text });
    T.txt(s, value, 2.9, y + 0.09, 3.05, 0.15, {
      size: 6.8, mono: true, bold: true, color: C.ink, align: "right",
    });
  });

  T.txt(s, "Storage is trivial. Throughput and cost are the design constraints.", 0.55, 5.88, 5.4, 0.2, {
    size: 9.8, serif: true, italic: true, color: C.ink,
  });

  T.rect(s, 0.55, 6.16, 5.4, 0.55, { fill: C.tealSoft, line: null });
  T.txt(s, "WHY PGVECTOR, NOT OPENSEARCH", 0.68, 6.23, 3.2, 0.13, {
    size: 5.4, bold: true, color: C.teal, tracking: 1.2,
  });
  T.txt(s, "30k chunks is small. One database to operate, hybrid search in SQL. OpenSearch is the documented scale-out path.", 0.68, 6.38, 5.1, 0.28, {
    size: 6.2, color: C.teal, lh: 1.02,
  });

  /* ── right: latency ──────────────────────────────────────────────────── */

  T.txt(s, "LATENCY BUDGET  ·  p95", 6.4, 1.82, 3.0, 0.18, {
    size: 6.8, bold: true, color: C.red, tracking: 2.0,
  });

  const barX = 6.4;
  const barW = 6.05;
  const barY = 2.16;
  T.rect(s, barX, barY, barW, 0.18, { fill: C.paper2, line: C.line, lw: 0.5 });
  T.rect(s, barX, barY, (2 / 6) * barW, 0.18, { fill: C.red, line: null });
  T.vline(s, barX + (2 / 6) * barW, barY - 0.04, 0.26, C.ink, 1.0);

  T.txt(s, "0", barX, barY - 0.15, 0.2, 0.12, { size: 5.4, mono: true, color: C.muted2 });
  T.txt(s, "2 s  ·  first token", barX + (2 / 6) * barW - 0.55, barY - 0.15, 1.2, 0.12, {
    size: 5.4, mono: true, color: C.red, align: "center",
  });
  T.txt(s, "6 s  ·  full answer", barX + barW - 1.0, barY - 0.15, 1.0, 0.12, {
    size: 5.4, mono: true, color: C.muted, align: "right",
  });

  T.txt(s, "TTFT", barX, barY + 0.23, 0.7, 0.13, { size: 5.6, bold: true, color: C.red });
  T.txt(s, "retrieve timeout 800 ms  ·  LLM timeout 12 s  ·  jittered retries ×2  ·  circuit breaker → search-only", barX + 0.65, barY + 0.23, 5.38, 0.13, {
    size: 5.8, color: C.muted,
  });

  /* ── right: cost ─────────────────────────────────────────────────────── */

  T.txt(s, "COST PER INTERACTION", 6.4, 2.78, 3.2, 0.18, {
    size: 6.8, bold: true, color: C.red, tracking: 2.0,
  });

  T.rect(s, 6.4, 3.0, 6.38, 0.38, { fill: C.paper2, line: null });
  T.txt(
    s,
    "CPI = Σ (tokens_in × p_in + tokens_out × p_out) + embeddings + rerank + infra ÷ interactions",
    6.52, 3.11, 6.15, 0.16,
    { size: 6.0, mono: true, color: C.ink },
  );

  const cols = [
    ["INTERACTIONS / MO", 6.4, 1.5],
    ["LLM + EMBED", 8.02, 1.25],
    ["INFRA SHARE", 9.45, 1.2],
    ["CPI", 10.75, 2.03],
  ];
  cols.forEach(([label, x, w]) => {
    T.txt(s, label, x, 3.52, w, 0.13, {
      size: 5.2, bold: true, color: C.muted2, tracking: 1.0,
      align: x > 10 ? "right" : "left",
    });
  });
  T.hline(s, 6.4, 3.68, 6.38, C.line, 0.5);

  const cost = [
    ["10k", "$60", "$40", "$0.010"],
    ["100k", "$600", "$150", "$0.0075"],
    ["1M", "$6,000", "$800", "$0.0068"],
  ];
  cost.forEach(([vol, llm, infra, cpi], i) => {
    const y = 3.78 + i * 0.3;
    T.hline(s, 6.4, y, 6.38, C.lineSoft, 0.4);
    T.txt(s, vol, 6.4, y + 0.08, 1.4, 0.14, { size: 7.2, mono: true, bold: true, color: C.ink });
    T.txt(s, llm, 8.02, y + 0.08, 1.25, 0.14, { size: 7.0, mono: true, color: C.text });
    T.txt(s, infra, 9.45, y + 0.08, 1.2, 0.14, { size: 7.0, mono: true, color: C.text });
    T.txt(s, cpi, 10.75, y + 0.08, 2.03, 0.14, {
      size: 7.2, mono: true, bold: true, color: C.red, align: "right",
    });
  });

  T.txt(s, "Illustrative monthly tiers, independent of the daily scenario above. Day 17: sandbox Bedrock price list.", 6.4, 4.74, 6.38, 0.22, {
    size: 5.9, italic: true, color: C.muted2, lh: 1.05,
  });

  /* ── levers ──────────────────────────────────────────────────────────── */

  T.txt(s, "COST LEVERS", 6.4, 5.06, 2.0, 0.16, {
    size: 6.2, bold: true, color: C.red, tracking: 1.8,
  });

  const levers = [
    "Semantic cache 30–40%",
    "Small model for guard + verify",
    "Skip generation for templated intents",
    "Incremental embedding on crawl",
  ];
  const lw = 1.505;
  const lg = 0.12;
  levers.forEach((l, i) => {
    const x = 6.4 + i * (lw + lg);
    T.rect(s, x, 5.27, lw, 0.42, { fill: C.white, line: C.line });
    T.txt(s, l, x + 0.08, 5.31, lw - 0.14, 0.34, {
      size: 6.0, color: C.text, lh: 1.0,
    });
  });

  /* ── degradation ladder ──────────────────────────────────────────────── */

  T.txt(s, "DEGRADATION LADDER", 6.4, 5.9, 2.6, 0.16, {
    size: 6.2, bold: true, color: C.red, tracking: 1.8,
  });

  const deg = [
    ["FULL ANSWER", "generation + receipts", C.ink, C.paper],
    ["SEARCH-ONLY", "ranked pages + snippets", C.paper2, C.text],
    ["STATIC FAQ", "CDN page + support", C.paper2, C.text],
  ];
  deg.forEach(([title, body, fill, color], i) => {
    const x = 6.4 + i * 2.12;
    T.rect(s, x, 6.12, 1.96, 0.52, { fill, line: C.line, lw: 0.5 });
    T.txt(s, title, x + 0.1, 6.18, 1.76, 0.14, {
      size: 5.8, bold: true, color: i === 0 ? C.gold : C.red, tracking: 0.9,
    });
    T.txt(s, body, x + 0.1, 6.33, 1.76, 0.24, {
      size: 5.8, color: i === 0 ? C.paper : C.muted, lh: 1.0,
    });
    if (i < 2) {
      T.txt(s, "→", x + 1.96, 6.3, 0.16, 0.14, { size: 7, color: C.muted2 });
    }
  });

  T.footer(s, { num: 9 });

  T.notes(
    s,
    `MAKE THE MATH FEEL EASY, THEN NAME THE REAL CONSTRAINT.
• 100k sessions/day × 4 turns = 400k turns/day, which is only ~4.6 QPS average and ~50 QPS at a 10× campaign spike. That is not a storage problem.
• 3,000 pages × ~10 chunks = 30k chunks; at 1024 dimensions that is roughly 120 MB of vectors. pgvector is enough. OpenSearch is the documented scale-out path when the corpus or tenant count grows.
• The real budget is latency and tokens: p95 TTFT ≤2 s and full answer ≤6 s, with retrieve at 800 ms and the LLM at 12 s timeouts, jittered retries and a circuit breaker to search-only.
• Cost levers: semantic cache at 30–40%, small models for guard/intent/verify, skip generation for templated intents, incremental embedding on crawl.
• The cost table is deliberately labelled illustrative. On Day 17 we replace it with the sandbox's Bedrock price list. Judges reward the model, not a fake precise number.
• Degradation ladder: full answer → search-only ranked results → static FAQ + support. Still useful when the model is unavailable.`,
  );
}
