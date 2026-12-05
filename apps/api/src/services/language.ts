import type { Lang } from "@sahaj/types";

const HINGLISH_MARKERS =
  /\b(kya|kaise|kitna|kitni|kitne|mera|meri|mujhe|hai|hain|nahi|karo|karein|chahiye|milega|milegi|paise|khata|kholna|batao|bataiye|ke\s+liye|ka|ki|se|par|aur|ya)\b/i;

export function detectLang(text: string): Lang {
  if (/[\u0900-\u097F]/.test(text)) return "hi";
  if (HINGLISH_MARKERS.test(text)) return "hinglish";
  return "en";
}
