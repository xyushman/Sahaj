import type { Lang, RequestedLang } from "@sahaj/types";

const HINGLISH_MARKERS =
  /\b(kya|kaise|kaisi|kitna|kitni|kitne|mera|meri|mere|mujhe|hai|hain|nahi|na|karo|karein|kar|chahiye|milega|milegi|paise|paisa|khata|khate|kholna|kholne|batao|bataiye|ke\s+liye|ka|ki|se|par|aur|ya|sahi|kaunsa|kounsa|jankari|bharosa|shulk|byaj|avadhi|jama|dhokha|madad|sampark)\b/i;

/** Devanagari script, including danda and matras. */
const DEVANAGARI = /[\u0900-\u097F]/;

export function detectLang(text: string): Lang {
  if (DEVANAGARI.test(text)) return "hi";

  const romanHindi = (text.match(HINGLISH_MARKERS) ?? []).length;
  if (romanHindi >= 1) return "hinglish";

  return "en";
}

/**
 * A client can pin English or Hindi. "auto" detects the language; a pinned
 * Hindi answer still works for an English question (the assistant translates),
 * while Hinglish is only ever detected, never forced.
 */
export function resolveLang(message: string, requested: RequestedLang | undefined): Lang {
  if (requested === "en" || requested === "hi") return requested;
  return detectLang(message);
}

export function isDevanagari(text: string): boolean {
  return DEVANAGARI.test(text);
}
