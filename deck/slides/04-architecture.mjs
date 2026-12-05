import { C } from "../lib/theme.mjs";

/** 04 — Architecture, hand-laid as native editable shapes. */
export default function slide04(T) {
  const s = T.slide(true);
  T.header(s, {
    num: "04",
    kicker: "ARCHITECTURE",
    title: "One pipeline, two loops: serve answers; audit the site.",
    sub: "Edge → API → trust core → data. The crawl loop keeps the index fresh, and the pointer flip keeps it reversible.",
    dark: true,
    right: "AWS  ·  ECS FARGATE  ·  AURORA + PGVECTOR",
  });

  const AI = "6E8FBF"; // muted steel blue, readable on ink

  const node = (x, y, w, h, title, body, accent, o = {}) => {
    T.rect(s, x, y, w, h, { fill: C.ink2, line: C.darkLine, lw: 0.6 });
    T.rect(s, x, y, w, 0.035, { fill: accent, line: null });
    T.txt(s, title, x + 0.1, y + 0.1, w - 0.18, 0.2, {
      size: o.ts ?? 6.8, bold: true, color: C.paper, tracking: 0.6,
    });
    if (body) {
      T.txt(s, body, x + 0.1, y + 0.3, w - 0.18, h - 0.34, {
        size: o.bs ?? 6.0, color: C.darkMuted, lh: 1.13,
      });
    }
  };

  /* ── ingress row ─────────────────────────────────────────────────────── */

  node(0.55, 1.78, 2.02, 1.02, "AU WEBSITE", "<script src=sahaj.js>  ·  Shadow-DOM widget  ·  chat / search / voice", C.gold);
  node(2.86, 1.78, 1.55, 1.02, "CLOUDFRONT + WAF", "TLS 1.3 · bot control · managed rules", C.gold);
  node(4.7, 1.95, 0.92, 0.68, "ALB", "health checks\nSSE draining", C.gold, { ts: 6.4, bs: 5.7 });
  node(5.92, 1.78, 2.0, 1.02, "API SERVICE · ECS", "sessions · chat SSE · search · suggestions · feedback   ·   autoscale 2→20", C.red);
  node(8.22, 1.78, 1.42, 0.56, "REDIS", "rate · session · cache", C.teal, { ts: 6.4, bs: 5.5 });
  node(9.95, 1.78, 2.83, 1.02, "ADMIN CONSOLE", "crawl · conflicts · gaps · config · eval · audit   ·   JWT / RBAC", AI);

  T.arrow(s, 2.57, 2.29, 2.86, 2.29, { color: C.darkMuted, width: 1.1 });
  T.txt(s, "HTTPS + SSE", 2.57, 2.36, 0.9, 0.12, { size: 5.2, color: C.darkMuted });

  T.arrow(s, 4.41, 2.29, 4.7, 2.29, { color: C.darkMuted, width: 1.1 });
  T.arrow(s, 5.62, 2.29, 5.92, 2.29, { color: C.darkMuted, width: 1.1 });

  // API ↔ Redis
  T.arrow(s, 7.92, 2.05, 8.22, 2.05, {
    color: C.darkMuted, width: 1.0, beginArrow: "triangle", endArrow: "triangle",
  });
  T.txt(s, "rate · ctx · semantic cache", 8.18, 2.38, 1.55, 0.12, {
    size: 5.1, color: C.darkMuted,
  });

  // admin → API (under Redis, into the API's right edge)
  T.arrow(s, 9.95, 2.58, 7.92, 2.58, { color: C.darkMuted, width: 0.9 });
  T.txt(s, "JWT / RBAC", 8.55, 2.61, 1.0, 0.12, { size: 5.2, color: C.darkMuted });

  // API invokes the pipeline
  T.arrow(s, 7.2, 2.8, 7.2, 3.02, { color: C.darkMuted, width: 1.0 });
  T.txt(s, "invoke", 7.26, 2.84, 0.5, 0.12, { size: 5.0, color: C.darkMuted });

  /* ── answer pipeline ─────────────────────────────────────────────────── */

  T.rect(s, 0.55, 3.02, 6.95, 1.93, { fill: C.ink2, line: C.darkLine, lw: 0.7 });
  T.rect(s, 0.55, 3.02, 0.035, 1.93, { fill: C.red, line: null });
  T.txt(s, "ANSWER PIPELINE  ·  STREAMED OVER SSE", 0.7, 3.11, 5.0, 0.18, {
    size: 6.4, bold: true, color: C.paper, tracking: 1.2,
  });

  const stages = [
    ["01", "INPUT GUARD", "PII + credential scrub · injection score · 1k cap"],
    ["02", "INTENT + LANG", "EN/HI/Hinglish · normalise · INFO / COMPARE / SECURE / ADVICE"],
    ["03", "RETRIEVE", "BM25 + pgvector → RRF 40 → rerank 8 · facts · cache"],
    ["04", "GENERATE", "strict prompt · JSON claims · Claude on Bedrock"],
    ["05", "VERIFY", "per-claim entailment · number/date regex · drop or retry"],
    ["06", "OUTPUT GUARD", "advice filter · link allow-list · translate · receipts"],
  ];
  const sw = 1.035;
  const gap = 0.092;
  stages.forEach(([n, name, detail], i) => {
    const x = 0.67 + i * (sw + gap);
    T.hline(s, x, 3.36, sw, C.darkLine, 0.6);
    T.txt(s, n, x, 3.41, 0.28, 0.14, { size: 6.2, mono: true, color: C.gold });
    T.txt(s, name, x, 3.57, sw, 0.28, {
      size: 6.6, bold: true, color: C.paper, lh: 0.96, tracking: 0.35,
    });
    T.txt(s, detail, x, 3.9, sw, 0.72, { size: 6.0, color: C.darkMuted, lh: 1.1 });
    if (i < stages.length - 1) {
      T.arrow(s, x + sw + 0.012, 3.7, x + sw + gap - 0.012, 3.7, {
        color: C.darkMuted, width: 0.7,
      });
    }
  });

  T.txt(s, "MODEL TIERING   small model for 01–02 and 05  ·  strong model only for 04", 0.7, 4.72, 6.6, 0.14, {
    size: 5.6, color: C.darkMuted, tracking: 0.4,
  });

  /* ── data + AI column ────────────────────────────────────────────────── */

  node(7.75, 3.02, 2.2, 0.86, "BEDROCK", "Claude generation · small model for guard/verify · embeddings + rerank", AI, { bs: 5.8 });
  node(7.75, 4.02, 2.2, 0.93, "AURORA POSTGRES", "pages · 30k chunks + pgvector · FTS · facts · conflicts · messages", C.teal, { bs: 5.8 });

  node(10.25, 3.02, 2.53, 1.93, "S3 + INDEX VERSIONS", null, C.gold);
  T.txt(s, "RAW SNAPSHOTS", 10.36, 3.38, 2.2, 0.13, {
    size: 5.2, bold: true, color: C.gold, tracking: 1.1,
  });
  T.txt(s, "HTML / PDF snapshots · eval reports · versioned, lifecycle to IA", 10.36, 3.53, 2.3, 0.42, {
    size: 5.9, color: C.darkMuted, lh: 1.1,
  });
  T.hline(s, 10.36, 4.2, 2.3, C.darkLine, 0.5);
  T.txt(s, "PUBLISH POINTER", 10.36, 4.28, 2.2, 0.13, {
    size: 5.2, bold: true, color: C.gold, tracking: 1.1,
  });
  T.txt(s, "active_index_version · atomic blue-green flip · rollback = flip back", 10.36, 4.43, 2.3, 0.42, {
    size: 5.9, color: C.darkMuted, lh: 1.1,
  });

  T.arrow(s, 7.5, 3.45, 7.75, 3.45, { color: C.darkMuted, width: 1.0 });
  T.arrow(s, 7.5, 4.48, 7.75, 4.48, { color: C.darkMuted, width: 1.0 });
  T.txt(s, "generate", 7.46, 3.24, 0.6, 0.12, { size: 5.0, color: C.darkMuted });
  T.txt(s, "retrieve", 7.46, 4.27, 0.6, 0.12, { size: 5.0, color: C.darkMuted });

  T.arrow(s, 9.95, 4.48, 10.25, 4.48, { color: C.darkMuted, width: 0.9, beginArrow: "triangle", endArrow: "triangle" });
  T.txt(s, "pointer", 9.94, 4.3, 0.5, 0.12, { size: 5.0, color: C.darkMuted });

  /* ── crawl lane ──────────────────────────────────────────────────────── */

  node(0.55, 5.42, 1.5, 0.7, "EVENTBRIDGE", "daily 02:00 IST\n+ on-demand", C.gold, { ts: 6.4, bs: 5.6 });
  node(2.2, 5.42, 1.4, 0.7, "SQS + DLQ", "priority URL\nfrontier", C.gold, { ts: 6.4, bs: 5.6 });
  node(3.75, 5.27, 4.2, 0.98, "CRAWLER / INDEXER WORKERS", "fetch → extract → dedupe → chunk → embed → fact-extract → conflict-check → publish", C.gold, { ts: 6.6, bs: 6.1 });

  T.arrow(s, 2.05, 5.77, 2.2, 5.77, { color: C.darkMuted, width: 1.0 });
  T.arrow(s, 3.6, 5.77, 3.75, 5.77, { color: C.darkMuted, width: 1.0 });
  T.arrow(s, 7.95, 5.45, 11.5, 5.45, { color: C.darkMuted, width: 1.0, endArrow: "none" });
  T.arrow(s, 11.5, 5.45, 11.5, 4.95, { color: C.darkMuted, width: 1.0 });
  T.txt(s, "snapshots + index publish", 8.2, 5.28, 2.4, 0.12, { size: 5.0, color: C.darkMuted });

  T.arrow(s, 7.85, 5.27, 7.85, 4.95, { color: C.darkMuted, width: 1.0 });
  T.txt(s, "index vN+1", 7.9, 5.0, 0.8, 0.12, { size: 5.0, color: C.darkMuted });

  /* ── observability strip ─────────────────────────────────────────────── */

  T.rect(s, 0.55, 6.45, 12.233, 0.34, { fill: C.ink2, line: C.darkLine, lw: 0.5 });
  T.txt(s, "OBSERVABILITY", 0.66, 6.54, 1.2, 0.14, {
    size: 5.8, bold: true, color: C.gold, tracking: 1.2,
  });
  T.txt(
    s,
    "CloudWatch  ·  OpenTelemetry → X-Ray  ·  cost per interaction  ·  synthetic canary every 5 min  ·  alarms → SNS  ·  no raw PII in logs",
    1.8, 6.54, 10.8, 0.14,
    { size: 5.7, color: C.darkMuted },
  );

  T.txt(s, "Blue-green publish: sanity-check page/chunk deltas and smoke queries, then flip the active pointer atomically.", 0.55, 6.82, 11.8, 0.14, {
    size: 5.8, italic: true, color: C.darkMuted,
  });

  T.footer(s, { num: 4, dark: true });

  T.notes(
    s,
    `TRACE ONE REQUEST, THEN TRACE ONE CRAWL.
• Request path: widget → CloudFront/WAF → ALB → API. API streams SSE, uses Redis for rate limits, session context and semantic cache, and calls the answer pipeline.
• The pipeline is deliberately boring: guard, normalise and route, hybrid retrieve, generate structured claims, verify each claim, guard the output. The strong model is used only for generation; everything else is small or deterministic.
• Data path: Aurora stores pages, chunks with pgvector, FTS, facts, conflicts and conversations. S3 holds raw snapshots. Index versions are a pointer, so a bad crawl is one flip away from rollback.
• Crawl loop: EventBridge daily at 02:00 IST (or admin-triggered) → SQS priority frontier → workers fetch, extract, dedupe, chunk, embed, extract facts, detect conflicts, publish a new index version.
• Observability is part of the architecture, not an afterthought: one trace across guard → retrieve → generate → verify, plus cost per interaction and a synthetic canary.`,
  );
}
