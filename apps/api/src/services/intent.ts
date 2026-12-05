import type { Intent } from "@sahaj/types";

/**
 * Phase 1 rule-based router. Phase 2 replaces this with a small classifier,
 * but the enum and downstream behaviour stay identical.
 */
export function detectIntent(message: string): Intent {
  const text = message.toLowerCase();

  if (
    /\b(block|lost|stolen|freeze|unfreeze|dispute|transfer|balance|statement|cheque book|debit card)\b/.test(
      text,
    )
  ) {
    return "SECURE_ACTION";
  }

  if (/\b(human|agent|executive|call me|complaint|escalate|email support)\b/.test(text)) {
    return "HUMAN_HELP";
  }

  if (
    /\b(should i|advice|recommend|invest|portfolio|financial plan|good investment)\b/.test(text)
  ) {
    return "ADVICE";
  }

  if (/\b(compare|comparison|vs\.?|versus|difference between)\b/.test(text)) {
    return "COMPARE";
  }

  if (/\b(eligib|eligible|qualify|qualification)\b/.test(text)) {
    return "ELIGIBILITY";
  }

  if (/\b(which|best|suitable|suggest|help me choose|find my)\b/.test(text)) {
    return "JOURNEY";
  }

  return "INFO";
}
