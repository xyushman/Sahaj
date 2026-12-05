import { C } from "../lib/theme.mjs";

/** 06 — Multilingual + voice. */
export default function slide06(T) {
  const s = T.slide();
  T.header(s, {
    num: "06",
    kicker: "LANGUAGE & VOICE",
    title: "Hinglish is not a translation problem. It's a retrieval problem.",
    sub: "Normalise the query, not the website. English pages stay the source of truth; the answer meets the user in their script.",
    right: "EN  ·  HI  ·  HINGLISH",
  });

  /* ── left: one query, seven steps ────────────────────────────────────── */

  T.txt(s, "ONE QUERY, SEVEN STEPS", 0.55, 1.82, 3.4, 0.18, {
    size: 6.8, bold: true, color: C.red, tracking: 2.0,
  });

  T.rect(s, 0.55, 2.06, 6.02, 0.58, { fill: C.ink, line: null });
  T.txt(s, "“fd pe interest kitna milega senior citizen ko”", 0.7, 2.19, 4.9, 0.26, {
    size: 10.2, color: C.paper,
  });
  T.txt(s, "hi-Latn · detected", 5.0, 2.25, 1.42, 0.14, {
    size: 5.8, mono: true, color: C.gold, align: "right",
  });

  const steps = [
    ["LANGUAGE ID", "hi-Latn (Hinglish) · detect and keep the original text for echo."],
    ["NORMALISE", "“fd” → fixed deposit; spelling variants, repeated letters and common Roman-Hindi forms."],
    ["TRANSLITERATE", "Roman Hindi → Devanagari in memory; meaning preserved, original script retained for the reply."],
    ["CANONICAL QUERY", "“fixed deposit interest rate for senior citizens, tenure 1–2 years”."],
    ["RETRIEVE", "Multilingual embedding + BM25 directly on English pages. No translated mirror index."],
    ["GENERATE", "Answer written in Hinglish; every number is injected from the Fact Registry, not re-typed."],
    ["RECEIPTS", "Citations keep the English page title, URL and anchor. The receipt never gets translated."],
  ];

  T.vline(s, 0.66, 2.95, 2.95, C.line, 0.8);
  steps.forEach(([label, body], i) => {
    const y = 2.77 + i * 0.45;
    T.rect(s, 0.56, y + 0.045, 0.2, 0.2, { fill: C.redSoft, line: null });
    T.txt(s, String(i + 1).padStart(2, "0"), 0.56, y + 0.08, 0.2, 0.12, {
      size: 5.6, mono: true, bold: true, color: C.red, align: "center",
    });
    T.txt(s, label, 0.88, y + 0.03, 1.18, 0.15, {
      size: 5.8, bold: true, color: C.red, tracking: 0.9,
    });
    T.txt(s, body, 2.06, y + 0.01, 4.5, 0.4, {
      size: 7.2, color: C.text, lh: 1.08,
    });
  });

  T.txt(s, "The website stays English. Only the interface moves.", 0.55, 6.16, 6.0, 0.22, {
    size: 10.2, serif: true, italic: true, color: C.ink,
  });

  /* ── right: one fact, three scripts ──────────────────────────────────── */

  T.txt(s, "SAME FACT, THREE SCRIPTS", 7.0, 1.82, 3.4, 0.18, {
    size: 6.8, bold: true, color: C.red, tracking: 2.0,
  });

  const samples = [
    ["EN", "What is the FD rate for senior citizens?", C.blue, null],
    ["हिं", "वरिष्ठ नागरिकों के लिए एफडी दर क्या है?", C.gold, "Nirmala UI"],
    ["HI-EN", "fd pe interest kitna milega senior citizen ko", C.teal, null],
  ];
  samples.forEach(([lang, text, color, font], i) => {
    const y = 2.06 + i * 0.76;
    T.rect(s, 7.0, y, 5.78, 0.68, { fill: C.white, line: C.line });
    T.rect(s, 7.0, y, 0.04, 0.68, { fill: color, line: null });
    T.txt(s, lang, 7.14, y + 0.1, 0.5, 0.16, {
      size: 6.4, bold: true, color, tracking: 1.0, font: font ?? undefined,
    });
    T.txt(s, text, 7.7, y + 0.09, 4.92, 0.5, {
      size: 9.0, color: C.text, font: font ?? undefined, lh: 1.05,
    });
  });

  // fact mapping
  T.rect(s, 7.0, 4.4, 5.78, 0.62, { fill: C.tealSoft, line: null });
  T.txt(s, "ONE FACT  ·  ONE RECEIPT", 7.14, 4.48, 2.4, 0.14, {
    size: 5.7, bold: true, color: C.teal, tracking: 1.4,
  });
  T.txt(
    s,
    "FD  ·  rate  ·  qualifier senior_citizen  ·  tenure 1–2 yr  →  aubank.in/fixed-deposit#senior-citizen",
    7.14, 4.64, 5.5, 0.3,
    { size: 6.4, mono: true, color: C.teal, lh: 1.05 },
  );

  /* ── voice ───────────────────────────────────────────────────────────── */

  T.txt(s, "VOICE, WITHOUT THE MAGIC", 7.0, 5.22, 3.4, 0.18, {
    size: 6.8, bold: true, color: C.red, tracking: 2.0,
  });

  const voice = [
    ["WEB SPEECH", "en-IN / hi-IN, zero server cost"],
    ["TRANSCRIPT", "shown and editable before send"],
    ["SAME PIPELINE", "no second answer path"],
    ["READ-BACK", "Polly or speechSynthesis, optional"],
  ];
  const vw = 1.32;
  const vgap = 0.116;
  voice.forEach(([title, body], i) => {
    const x = 7.0 + i * (vw + vgap);
    T.rect(s, x, 5.46, vw, 0.58, { fill: C.white, line: C.line });
    T.txt(s, title, x + 0.08, 5.52, vw - 0.12, 0.14, {
      size: 5.3, bold: true, color: C.red, tracking: 0.8,
    });
    T.txt(s, body, x + 0.08, 5.68, vw - 0.14, 0.3, {
      size: 5.8, color: C.muted, lh: 1.0,
    });
    if (i < voice.length - 1) {
      T.txt(s, "›", x + vw + 0.018, 5.66, 0.08, 0.14, { size: 8, color: C.muted2 });
    }
  });

  T.txt(
    s,
    "Numbers are shown as text before send, so a mis-heard rate is visible before it becomes an answer. Fallback: Amazon Transcribe streaming via WebSocket.",
    7.0, 6.18, 5.78, 0.36,
    { size: 6.6, color: C.muted, lh: 1.12 },
  );

  /* ── parity strip ────────────────────────────────────────────────────── */

  T.rect(s, 0.55, 6.6, 12.233, 0.3, { fill: C.ink, line: null });
  T.txt(s, "PARITY TARGET", 0.68, 6.68, 1.2, 0.14, {
    size: 5.8, bold: true, color: C.gold, tracking: 1.4,
  });
  T.txt(
    s,
    "≤5-point correctness gap across EN / HI / Hinglish  ·  120 cases per language  ·  code-mixed, typo and transliteration cases included",
    1.9, 6.67, 10.7, 0.15,
    { size: 6.5, color: C.paper },
  );

  T.footer(s, { num: 6 });

  T.notes(
    s,
    `LANGUAGE IS A RETRIEVAL DECISION, NOT A TRANSLATION LAYER.
• The user's words are normalised into a canonical English query, then matched against English pages with multilingual embeddings and BM25. We do not maintain a translated copy of the site.
• The answer is generated in the user's language and script, but numbers come from the Fact Registry and citations keep the English source. That keeps the receipt reproducible.
• Voice is deliberately unmagical: browser Web Speech API first, transcript shown and editable before send, same answer pipeline, optional read-back. The editable transcript is the safety feature for numbers.
• Three samples on the right are the same fact expressed in EN, Hindi and Hinglish. The benchmark holds one fact and scores all three languages against it, with a ≤5-point parity target.
• Be honest: beyond EN/HI/Hinglish is untested in this prototype.`,
  );
}
