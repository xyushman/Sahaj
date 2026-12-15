import { C } from "../lib/theme.mjs";

/** 03 — D1–D8, one dense visual. */
export default function slide03(T) {
  const s = T.slide();
  T.header(s, {
    num: "03",
    kicker: "WHY IT WINS",
    title: "Eight choices that make an answer defensible.",
    sub: "Crawl → embed → chat is table stakes. These are the choices a bank can actually audit.",
    right: "D1–D8  ·  DIFFERENTIATORS",
  });

  const items = [
    ["D1", "Receipts", "Answers decompose into claims. Each claim cites a chunk; a verifier drops anything its chunk does not entail.", "Attacks hallucination directly — the first scored metric."],
    ["D2", "Fact Registry", "Rates, fees, limits and eligibility become typed facts with effective dates. Numbers are templated, then regex-checked.", "“Never invent a rate” becomes an invariant, not a prompt."],
    ["D3", "Content Health", "Admin console shows conflicting values, stale pages, redirect chains, duplicates and top unanswered questions.", "Solves Task 1 — and gives AU ROI beyond the chatbot."],
    ["D4", "Hinglish-native", "Language ID → transliteration and spell fix → canonical English query → answer in the user's script. Multilingual embeddings.", "Real users type “mera account freeze kyu hua”."],
    ["D5", "Handoff Router", "INFO vs SECURE_ACTION vs HUMAN_HELP vs ADVICE. Secure intents are answered with a channel, never generated.", "Task 2 + Task 4 in one mechanism; zero transaction surface."],
    ["D6", "Cost per turn", "Every answered turn reports provider tokens, a list-price cost and whether those tokens were measured or estimated. Zero is a real zero; an unpriced model says null.", "Turns “AI cost” from a slide into a number an operator can audit."],
    ["D7", "Zero-friction embed", "One script tag → 57 KB raw / 15 KB gzip Shadow-DOM component. CSS-variable theming, npm package, no global leakage or layout shift.", "Task 5 without a performance tax on AU's site."],
    ["D8", "Bench-in-CI", "360 cases across EN/HI/Hinglish, eight categories, red-team suite. Every merge runs the bench and publishes confidence intervals.", "Reproducible evidence is explicitly on the scoresheet."],
  ];

  const colW = 2.92;
  const x0 = 0.55;
  const gapX = 0.163;
  const rowY = [1.82, 4.3];
  const rowH = 2.3;

  items.forEach(([id, name, what, why], i) => {
    const col = i % 4;
    const row = Math.floor(i / 4);
    const x = x0 + col * (colW + gapX);
    const y = rowY[row];

    T.hline(s, x, y, colW, C.ink, 1.4);
    T.txt(s, id, x, y + 0.12, 0.4, 0.18, {
      size: 7.2, mono: true, bold: true, color: C.gold, tracking: 0.8,
    });
    T.txt(s, name, x + 0.48, y + 0.08, colW - 0.48, 0.4, {
      size: 11.6, bold: true, color: C.ink, lh: 0.98,
    });
    T.txt(s, what, x, y + 0.58, colW, 1.0, {
      size: 7.9, color: C.text, lh: 1.16,
    });

    T.hline(s, x, y + 1.72, colW, C.lineSoft, 0.5);
    T.txt(s, "WHY IT WINS", x, y + 1.8, 1.2, 0.14, {
      size: 5.6, bold: true, color: C.muted2, tracking: 1.4,
    });
    T.txt(s, why, x, y + 1.96, colW, 0.34, {
      size: 7.2, color: C.red, lh: 1.06,
    });
  });

  T.hline(s, 0.55, 6.69, 12.233, C.line, 0.6);
  T.txt(s, "DELIBERATELY OUT OF SCOPE", 0.55, 6.77, 2.2, 0.14, {
    size: 5.8, bold: true, color: C.muted, tracking: 1.4,
  });
  T.txt(
    s,
    "Account lookups  ·  balances  ·  transactions  ·  personalised advice  ·  non-authorised crawling  ·  fine-tuning the base model",
    2.5, 6.76, 10.2, 0.16,
    { size: 6.7, color: C.muted },
  );

  T.footer(s, { num: 3 });

  T.notes(
    s,
    `DO NOT READ ALL EIGHT. Pick the three that map to the scoring.
• D1 + D2 are the trust core: claim-level receipts and a typed Fact Registry. They answer "how do you know?" and "how do you never invent a rate?".
• D3 is the commercial wedge: the same index audits AU's own site for conflicting, stale and missing content. That is a tool the content and compliance team keeps using after the demo.
• D5 + D6 handle the uncomfortable questions safely: secure actions never touch generation; "which account is best?" becomes a guided comparison of published criteria, not advice.
• D7 + D8 are engineering credibility: a sub-20 KB embed and a benchmark that fails the build on regression.
• Read the out-of-scope strip out loud. Judges score honesty about boundaries.`,
  );
}
