import { C } from "../lib/theme.mjs";

/** 05 — Grounding pipeline, claim anatomy, verdicts. */
export default function slide05(T) {
  const s = T.slide();
  T.header(s, {
    num: "05",
    kicker: "GROUNDING",
    title: "Six gates between a question and a sentence.",
    sub: "Every stage is allowed to refuse. That is what makes the answer worth trusting.",
    right: "NO CITATION  →  NO ANSWER",
  });

  const steps = [
    ["01", "INPUT GUARD", "PII and credential scrub before storage or the model. Injection heuristics + classifier. 1,000-character cap."],
    ["02", "ROUTE", "Language ID and normalisation. Intent: INFO, COMPARE, ELIGIBILITY, JOURNEY, SECURE_ACTION, HUMAN_HELP, ADVICE, OUT_OF_SCOPE."],
    ["03", "RETRIEVE", "BM25 + pgvector → RRF top 40 → cross-encoder top 8. Query decomposition (≤3). Fact Registry lookup for numbers."],
    ["04", "GENERATE", "Strict system prompt; chunks delimited as untrusted data. Structured JSON: segments, claim IDs, citations."],
    ["05", "VERIFY", "Per-segment entailment against the cited chunk. Numbers, dates and units must appear in source. Regenerate once, then drop."],
    ["06", "GUARD + RENDER", "Advice and commitment filter. URL allow-list. Translate into the user's script; attach receipts and follow-ups."],
  ];

  const colW = 1.95;
  const gap = 0.092;
  steps.forEach(([n, name, detail], i) => {
    const x = 0.55 + i * (colW + gap);
    T.hline(s, x, 1.82, colW, C.ink, 1.3);
    T.txt(s, n, x, 1.92, 0.3, 0.16, { size: 7.0, mono: true, color: C.gold });
    T.txt(s, name, x, 2.1, colW, 0.24, {
      size: 8.1, bold: true, color: C.ink, tracking: 0.5, lh: 0.98,
    });
    T.txt(s, detail, x, 2.4, colW, 0.96, { size: 6.9, color: C.text, lh: 1.14 });
    if (i < steps.length - 1) {
      T.txt(s, "→", x + colW, 2.07, 0.09, 0.16, { size: 7, color: C.muted2 });
    }
  });

  /* ── claim anatomy ───────────────────────────────────────────────────── */

  T.txt(s, "ANATOMY OF A CLAIM", 0.55, 3.68, 3.0, 0.18, {
    size: 6.8, bold: true, color: C.red, tracking: 2.0,
  });
  T.txt(s, "The model proposes; the verifier disposes.", 0.55, 3.88, 5.8, 0.24, {
    size: 11.4, serif: true, color: C.ink,
  });

  const code = [
    '{ "segments": [',
    '    { "text": "Senior citizens earn 7.25% p.a. for 1–2 yr FDs.",',
    '      "claim_ids": ["c1"], "citations": ["chunk_8841"] } ],',
    '  "verdict": "answered", "confidence": 0.91 }',
  ].join("\n");

  T.rect(s, 0.55, 4.2, 6.0, 1.04, { fill: C.ink, line: null });
  T.txt(s, code, 0.68, 4.31, 5.78, 0.86, {
    size: 6.5, mono: true, color: C.paper, lh: 1.32,
  });

  const checks = [
    ["ENTAILMENT", "Does chunk_8841 actually state the rate, the tenure and the senior-citizen condition?"],
    ["NUMBERS", "Does 7.25% appear verbatim in the cited text or in a Fact Registry row with an effective date?"],
    ["LINKS", "Is every URL on the AU allow-list, and does it resolve to the cited chunk's page?"],
  ];
  checks.forEach(([label, body], i) => {
    const y = 5.42 + i * 0.37;
    T.hline(s, 0.55, y, 6.0, C.lineSoft, 0.5);
    T.txt(s, `0${i + 1}`, 0.55, y + 0.08, 0.22, 0.14, { size: 6.0, mono: true, color: C.gold });
    T.txt(s, label, 0.8, y + 0.07, 0.92, 0.15, {
      size: 5.8, bold: true, color: C.red, tracking: 1.0,
    });
    T.txt(s, body, 1.78, y + 0.05, 4.75, 0.28, { size: 6.9, color: C.text, lh: 1.05 });
  });

  /* ── verdicts ────────────────────────────────────────────────────────── */

  T.txt(s, "VERDICTS, NOT VIBES", 7.0, 3.68, 3.0, 0.18, {
    size: 6.8, bold: true, color: C.red, tracking: 2.0,
  });
  T.txt(s, "Four outcomes. Only one of them is an answer.", 7.0, 3.88, 5.7, 0.24, {
    size: 11.4, serif: true, color: C.ink,
  });

  const verdicts = [
    ["answered", C.green, "Evidence passes every check.", "Short answer, fact chips, receipts, follow-ups."],
    ["cannot_find", C.gold, "Top score below τ, or fewer than 50% of segments survive.", "Amber card: nearest official pages + support; logged to Content Gaps."],
    ["handoff", C.blue, "SECURE_ACTION or HUMAN_HELP intent.", "Official channel + one-line reason. Generation is skipped."],
    ["refused", C.muted, "ADVICE, abuse or out-of-scope.", "Brief, neutral message with a safe next step."],
  ];
  verdicts.forEach(([v, color, cond, ui], i) => {
    const y = 4.2 + i * 0.55;
    T.hline(s, 7.0, y, 5.78, C.lineSoft, 0.5);
    T.txt(s, v, 7.0, y + 0.1, 1.2, 0.16, {
      size: 6.4, mono: true, bold: true, color,
    });
    T.txt(s, cond, 8.25, y + 0.06, 2.0, 0.34, { size: 6.7, color: C.text, lh: 1.05 });
    T.txt(s, ui, 10.32, y + 0.06, 2.46, 0.34, { size: 6.5, color: C.muted, lh: 1.05 });
  });

  /* ── bottom rule ─────────────────────────────────────────────────────── */

  T.hline(s, 0.55, 6.56, 12.233, C.line, 0.7);
  T.txt(
    s,
    "Regenerate once  →  drop the claim  →  if fewer than half the claims survive, the whole answer becomes “I couldn't find this reliably.”",
    0.55, 6.65, 8.6, 0.18,
    { size: 7.2, color: C.text },
  );
  T.txt(s, "Every number is checked twice: against the cited text, and against the Fact Registry.", 8.2, 6.65, 4.58, 0.18, {
    size: 7.2, bold: true, color: C.red, align: "right",
  });

  T.footer(s, { num: 5 });

  T.notes(
    s,
    `THE PIPELINE IS THE PRODUCT.
• Gate 01 is privacy before intelligence: OTPs, PINs, card and Aadhaar numbers are masked before anything is stored or sent to a model.
• Gate 02 is where most bad answers are avoided: secure actions, human help and advice never reach the generator. They get a templated, cited route instead.
• Gate 03 retrieves hybrid (BM25 + vector), fuses with RRF, reranks to eight chunks, and pulls Fact Registry rows whenever the question asks for a number or eligibility.
• Gate 04 produces structured JSON, not prose. That is what makes claim-level verification possible.
• Gate 05 is the differentiator: entailment plus a numeric/date/unit check against the cited chunk. If a segment fails, regenerate once, then drop it. If more than half fail, the answer becomes cannot_find.
• Read the bottom-right line slowly: every number is checked twice. That is the sentence judges remember.`,
  );
}
