import { C } from "../lib/theme.mjs";

/**
 * 01 — Cover + problem.
 * One slide carries both the title and the customer pain so the deck stays at 10.
 */
export default function slide01(T) {
  const s = T.slide(true);

  // top rail
  T.rect(s, 0.55, 0.53, 0.09, 0.09, { fill: C.red, line: null });
  T.txt(s, "AUREKA 2026  ·  IDEA PHASE", 0.74, 0.48, 5.2, 0.2, {
    size: 7.6, bold: true, color: C.paper, tracking: 2.4,
  });
  T.txt(s, "AU SMALL FINANCE BANK  ·  CONVERSATIONAL SEARCH", 6.1, 0.48, 6.68, 0.2, {
    size: 6.8, color: C.darkMuted, align: "right", tracking: 1.4,
  });
  T.hline(s, 0.55, 0.78, 12.233, C.darkLine, 0.5);

  // wordmark
  T.txt(s, "Sahaj", 0.47, 1.02, 6.4, 1.35, {
    size: 96, serif: true, color: C.paper, tracking: -2.5,
  });
  T.hline(s, 0.55, 2.66, 1.15, C.red, 2.2);

  T.txt(s, "Ask AU anything — in any language — with receipts.", 0.55, 2.74, 8.0, 0.5, {
    size: 20.5, color: C.paper, lh: 1.0,
  });
  T.txt(
    s,
    "A trust-first search layer for AU's 3,000+ public pages. Every answer is split into claims; every claim carries a receipt; no rate, fee or limit is ever invented.",
    0.55, 3.34, 7.45, 0.72,
    { size: 10.8, color: C.darkMuted, lh: 1.22 },
  );

  // naming note
  T.vline(s, 9.18, 1.1, 2.7, C.darkLine, 0.6);
  T.txt(s, "सहज", 9.62, 0.98, 3.1, 0.95, {
    size: 58, font: "Nirmala UI", color: C.gold,
  });
  T.txt(s, "sahaj  ·  adjective", 9.65, 2.02, 3.1, 0.2, {
    size: 7.2, mono: true, color: C.darkMuted, tracking: 0.8,
  });
  T.txt(s, "simple, effortless.", 9.63, 2.28, 3.0, 0.3, {
    size: 13, serif: true, italic: true, color: C.paper,
  });
  T.txt(s, "The feeling we are designing for —\nnot the technology we are using.", 9.63, 2.76, 3.05, 0.55, {
    size: 8.6, color: C.darkMuted, lh: 1.2,
  });

  // problem band
  T.hline(s, 0.55, 4.83, 12.233, C.darkLine, 0.75);
  T.txt(s, "THE PROBLEM", 0.55, 5.0, 4.0, 0.2, {
    size: 7.5, bold: true, color: C.red, tracking: 2.6,
  });
  T.txt(
    s,
    "3,000+ pages of products, fees, policies and disclosures — and customers still can't find the one number they need.",
    0.55, 5.25, 11.95, 0.78,
    { size: 20.5, serif: true, color: C.paper, lh: 1.08 },
  );

  const cols = [
    ["FIND", "Answers buried across HTML pages, PDFs and dated fee schedules."],
    ["TRUST", "A wrong rate said confidently costs more than “I don't know.”"],
    ["SAFETY", "Generic chatbots drift into advice, transactions and PII."],
  ];
  cols.forEach(([label, body], i) => {
    const x = 0.55 + i * 4.03;
    T.hline(s, x, 6.31, 3.72, C.darkLine, 0.6);
    T.txt(s, label, x, 6.4, 0.8, 0.2, {
      size: 7.2, bold: true, color: C.gold, tracking: 2.0,
    });
    T.txt(s, body, x + 0.72, 6.38, 3.0, 0.42, {
      size: 8.3, color: C.darkMuted, lh: 1.15,
    });
  });

  T.txt(s, "Team Sahaj  ·  two builders  ·  prototype 10–20 Dec", 0.55, 7.18, 6.5, 0.16, {
    size: 6.4, color: C.darkMuted, tracking: 0.5,
  });
  T.txt(s, "01 / 10", 11.98, 7.18, 0.8, 0.16, {
    size: 6.4, color: C.darkMuted, align: "right", tracking: 0.9,
  });

  T.notes(
    s,
    `OPEN ON THE GAP, NOT THE TECHNOLOGY.
• AU's public site is ~3,000 HTML pages plus linked PDFs: products, fees, T&Cs, disclosures. Customers arrive with a specific number in mind and leave without it.
• The expensive failure is not "no answer"; it is a confident wrong answer about a rate or a fee. In a regulated bank, that is a trust incident.
• Sahaj is named for the feeling, not the stack: simple, effortless, and backed by evidence. The rest of this deck shows how the evidence is enforced.
• The three bottom labels — FIND, TRUST, SAFETY — map directly to the required tasks: discovery, grounded answers, and safe routing.`,
  );
}
