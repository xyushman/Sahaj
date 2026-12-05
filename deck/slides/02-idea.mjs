import { C } from "../lib/theme.mjs";

/** 02 — One-sentence pitch + a realistic answer-card mock. */
export default function slide02(T) {
  const s = T.slide();
  T.header(s, {
    num: "02",
    kicker: "THE IDEA",
    title: "A search box that refuses to guess.",
    sub: "The product, in one sentence — and the answer card a customer actually sees.",
    right: "SAHAJ  ·  TRUST-FIRST SEARCH",
  });

  /* ── left: the sentence and the three mechanisms ─────────────────────── */

  T.txt(s, "ONE SENTENCE", 0.55, 1.86, 3.0, 0.2, {
    size: 7.4, bold: true, color: C.red, tracking: 2.4,
  });
  T.runs(
    s,
    [
      { t: "Sahaj answers only from AU's approved pages — in English, Hindi or Hinglish — and shows a " },
      { t: "receipt for every claim.", color: C.red },
    ],
    0.55, 2.12, 6.05, 1.45,
    { size: 21.5, serif: true, lh: 1.1 },
  );

  const principles = [
    ["01", "RECEIPTS", "Each claim is checked against the chunk it cites. Unsupported claims are dropped or rewritten — not softened."],
    ["02", "FACTS", "Rates, fees and limits come from a typed Fact Registry with effective dates. The model never types a number from memory."],
    ["03", "REFUSAL", "Thin evidence becomes a clear “I couldn't find this reliably”, plus the nearest official page and the support route."],
  ];

  principles.forEach(([n, label, body], i) => {
    const y = 3.86 + i * 0.78;
    T.hline(s, 0.55, y, 6.02, C.line, 0.6);
    T.txt(s, n, 0.55, y + 0.11, 0.35, 0.2, {
      size: 7.2, mono: true, color: C.gold,
    });
    T.txt(s, label, 0.95, y + 0.1, 1.15, 0.2, {
      size: 7.2, bold: true, color: C.red, tracking: 1.8,
    });
    T.txt(s, body, 2.08, y + 0.08, 4.48, 0.58, {
      size: 8.8, color: C.text, lh: 1.18,
    });
  });

  T.rect(s, 0.55, 6.36, 0.06, 0.36, { fill: C.red, line: null });
  T.txt(s, "If it can't be cited, it isn't said.", 0.76, 6.39, 5.4, 0.3, {
    size: 13, serif: true, italic: true, color: C.ink,
  });

  /* ── right: answer-card mock ─────────────────────────────────────────── */

  T.rect(s, 6.98, 1.82, 5.8, 4.95, {
    fill: C.white, line: C.line, shadow: true, shadowOpacity: 0.08,
  });

  // card title bar
  T.rect(s, 6.98, 1.82, 5.8, 0.48, { fill: C.ink, line: null });
  T.txt(s, "Sahaj", 7.14, 1.9, 1.0, 0.28, {
    size: 13, serif: true, color: C.paper,
  });
  T.txt(s, "EN  ·  HI  ·  Hinglish", 9.72, 1.94, 2.0, 0.2, {
    size: 6.8, color: C.darkMuted, align: "right", tracking: 0.5,
  });
  T.rect(s, 12.38, 2.0, 0.06, 0.06, { fill: C.green, line: null });
  T.txt(s, "live", 12.47, 1.94, 0.3, 0.16, {
    size: 5.8, color: C.darkMuted,
  });

  // user query
  T.rect(s, 7.16, 2.44, 4.42, 0.55, { fill: C.paper2, line: C.lineSoft });
  T.txt(s, "fd pe interest kitna milega senior citizen ko", 7.28, 2.55, 4.2, 0.2, {
    size: 8.5, color: C.text,
  });
  T.txt(s, "Hinglish detected · normalised to English retrieval query", 7.28, 2.77, 4.2, 0.15, {
    size: 5.7, color: C.muted2,
  });

  // answer
  T.runs(
    s,
    [
      { t: "Senior citizens ke liye 1–2 saal ki FD par " },
      { t: "7.25% p.a.", bold: true, color: C.red },
      { t: " milta hai. Ye AU ki published FD schedule se hai — tenure aur age proof ki condition ke saath." },
    ],
    7.16, 3.12, 5.44, 0.68,
    { size: 8.7, color: C.text, lh: 1.2 },
  );

  // fact chip
  T.rect(s, 7.16, 3.9, 3.48, 0.32, { fill: C.tealSoft, line: null });
  T.txt(s, "FACT REGISTRY", 7.24, 3.97, 1.0, 0.16, {
    size: 5.6, bold: true, color: C.teal, tracking: 1.2,
  });
  T.txt(s, "7.25% p.a.  ·  1–2 yr  ·  senior citizen", 8.24, 3.96, 2.3, 0.18, {
    size: 6.6, bold: true, color: C.teal,
  });

  // receipts
  T.txt(s, "RECEIPTS  ·  2", 7.16, 4.36, 2.0, 0.16, {
    size: 6.2, bold: true, color: C.muted, tracking: 1.6,
  });

  const receipts = [
    ["1", "Fixed Deposit — Interest Rates", "aubank.in/fixed-deposit#senior-citizen  ·  verified 12 Dec"],
    ["2", "Schedule of Charges (PDF, p.4)", "aubank.in/content/dam/…/schedule-of-charges.pdf#page=4"],
  ];
  receipts.forEach(([n, title, url], i) => {
    const y = 4.54 + i * 0.47;
    T.rect(s, 7.16, y, 0.2, 0.2, { fill: C.redSoft, line: null });
    T.txt(s, n, 7.16, y + 0.035, 0.2, 0.14, {
      size: 6, bold: true, color: C.red, align: "center",
    });
    T.txt(s, title, 7.45, y - 0.01, 4.9, 0.18, {
      size: 7.3, bold: true, color: C.text,
    });
    T.txt(s, url, 7.45, y + 0.17, 5.1, 0.15, {
      size: 5.8, mono: true, color: C.blue,
    });
  });

  // disclaimer + feedback
  T.rect(s, 7.16, 5.56, 3.06, 0.26, { fill: C.goldSoft, line: null });
  T.txt(s, "General information — not personalised advice", 7.22, 5.62, 2.95, 0.14, {
    size: 5.8, color: C.gold,
  });
  T.txt(s, "Useful?  Yes   No   Report", 10.42, 5.62, 2.2, 0.14, {
    size: 5.8, color: C.muted, align: "right",
  });

  // follow-ups
  const chips = ["Compare with savings", "Open FD — official page"];
  chips.forEach((c, i) => {
    T.rect(s, 7.16 + i * 2.0, 5.94, 1.86, 0.27, {
      fill: C.white, line: C.line, radius: 0.13,
    });
    T.txt(s, c, 7.22 + i * 2.0, 6.01, 1.74, 0.15, {
      size: 6.2, color: C.blue, align: "center",
    });
  });

  T.txt(s, "verdict answered  ·  2 receipts  ·  TTFT 1.4 s  ·  index v42", 7.16, 6.4, 5.4, 0.15, {
    size: 5.8, mono: true, color: C.muted2,
  });

  T.txt(s, "Illustrative mock. Live values are templated from the Fact Registry at request time.", 6.98, 6.84, 5.8, 0.15, {
    size: 5.7, italic: true, color: C.muted2, align: "right",
  });

  T.footer(s, { num: 2 });

  T.notes(
    s,
    `THE PITCH IN ONE BREATH.
• Every team will show crawl → embed → chat. The different question is: what stops a confident wrong number?
• Sahaj's answer: claim-level receipts, a typed Fact Registry for every number, and an explicit refusal state. The answer card on the right is not decoration; it is the contract with the customer.
• Walk the mock: Hinglish query in, normalised English retrieval, answer rendered back in Hinglish, two receipts with anchors and last-verified dates, a fact chip from the registry, a non-advice label, and two safe next actions.
• The footer of the card is the evidence trail: verdict, receipt count, TTFT, index version. Those fields are what the benchmark scores.`,
  );
}
