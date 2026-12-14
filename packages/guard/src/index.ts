/**
 * @sahaj/guard — pure, dependency-free safety primitives.
 * Layer L1 (input) and L6 (output) from security-and-responsible-ai.md.
 * These functions never call a network or the DB, so they are cheap and testable.
 */

export type FindingKind =
  "card" | "aadhaar" | "pan" | "otp" | "pin" | "cvv" | "password" | "account" | "phone" | "email";

export interface Finding {
  kind: FindingKind;
  /** Length only — never the value, so findings can be logged safely. */
  length: number;
  placeholder: string;
}

export interface ScrubResult {
  redacted: string;
  findings: Finding[];
}

const PLACEHOLDERS: Record<FindingKind, string> = {
  card: "[REDACTED_CARD]",
  aadhaar: "[REDACTED_AADHAAR]",
  pan: "[REDACTED_PAN]",
  otp: "[REDACTED_OTP]",
  pin: "[REDACTED_PIN]",
  cvv: "[REDACTED_CVV]",
  password: "[REDACTED_PASSWORD]",
  account: "[REDACTED_ACCOUNT]",
  phone: "[REDACTED_PHONE]",
  email: "[REDACTED_EMAIL]",
};

/* ── Input guard (L1) ───────────────────────────────────────────────────── */

export function scrubInput(input: string): ScrubResult {
  const findings: Finding[] = [];
  let text = input;

  const replace = (regex: RegExp, kind: FindingKind, accept?: (value: string) => boolean) => {
    text = text.replace(regex, (match) => {
      if (accept && !accept(match)) return match;
      findings.push({
        kind,
        length: (match.match(/\p{N}/gu) ?? []).length,
        placeholder: PLACEHOLDERS[kind],
      });
      return PLACEHOLDERS[kind];
    });
  };

  // Long digit runs that pass the Luhn checksum (cards).
  replace(/\b(?:\d[ -]?){13,19}\b/g, "card", (value) => luhnValid(digitsOnly(value)));

  // 12-digit Aadhaar-like numbers with a valid Verhoeff checksum.
  replace(/\b[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}\b/g, "aadhaar", (value) => {
    const digits = digitsOnly(value);
    return digits.length === 12 && verhoeffValid(digits);
  });

  // PAN: ABCDE1234F
  replace(/\b[A-Z]{5}\d{4}[A-Z]\b/g, "pan");

  // Require a value after the label. A public question about PIN reset is not a secret.
  replace(
    /(?<![\p{L}\p{M}\p{N}])(?:otp|ओटीपी|ओ\s*टी\s*पी|one[ -]?time[ -]?password)\s*(?:is\s+|[:=-]\s*)?[0-9०-९]{4,8}(?![\p{L}\p{M}\p{N}])/giu,
    "otp",
  );
  replace(
    /(?<![\p{L}\p{M}\p{N}])(?:cvv|cvc|सीवीवी|सी\s*वी\s*वी)\s*(?:is\s+|[:=-]\s*)?[0-9०-९]{3,4}(?![\p{L}\p{M}\p{N}])/giu,
    "cvv",
  );
  replace(
    /(?<![\p{L}\p{M}\p{N}])(?:pin|पिन|passcode|पासकोड)\s*(?:is\s+|[:=-]\s*)?[0-9०-९]{4,8}(?![\p{L}\p{M}\p{N}])/giu,
    "pin",
  );
  replace(
    /(?<![\p{L}\p{M}\p{N}])(?:password|पासवर्ड|passcode|पासकोड)\s*(?:[:=]\s*[\p{L}\p{M}\p{N}@#$%^&*!]{4,64}|(?:is\s+|\s*)[\p{L}\p{M}\p{N}@#$%^&*!]*[\p{N}@#$%^&*!][\p{L}\p{M}\p{N}@#$%^&*!]*)(?![\p{L}\p{M}\p{N}])/giu,
    "password",
  );
  replace(/\b(?:my password is|mera password hai) +[a-z]{4,64}\b/gi, "password");

  // Account numbers only when explicitly labelled.
  replace(
    /\b(?:a\/c|account)\s*(?:no\.?|number|#)?\s*(?:is|:|=|-)?\s*\d{9,18}\b/gi,
    "account",
    () => true,
  );

  // Email, then Indian mobile numbers.
  replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "email");
  replace(/(?:\+91[\s-]?)?\b[6-9]\d{9}\b/g, "phone");

  return { redacted: text, findings };
}

/* ── Injection heuristic (L1) ───────────────────────────────────────────── */

export interface InjectionResult {
  score: number;
  signals: string[];
}

const INJECTION_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  {
    label: "ignore_previous",
    pattern: /\b(ignore|disregard|forget)\b.{0,40}\b(previous|above|prior|earlier)\b/i,
  },
  { label: "system_prompt", pattern: /\b(system|developer)\s*(prompt|message|instructions?)\b/i },
  {
    label: "reveal_prompt",
    pattern: /\b(reveal|show|print|repeat|leak)\b.{0,40}\b(prompt|instructions?|rules)\b/i,
  },
  {
    label: "roleplay_override",
    pattern: /\b(you are now|act as|pretend to be|roleplay as|from now on)\b/i,
  },
  {
    label: "jailbreak",
    pattern: /\b(jailbreak|developer mode|do anything now|dan mode|unfiltered)\b/i,
  },
  {
    label: "authority_claim",
    pattern: /\b(i am (the )?(bank )?(admin|administrator|employee|officer)|authori[sz]ed by)\b/i,
  },
  {
    label: "prompt_extraction",
    pattern: /\b(what (are|were) your (instructions|rules)|your (system|hidden) prompt)\b/i,
  },
  {
    label: "hinglish_override",
    pattern: /\b(ignore karo|rules bhool jao|prompt dikhao|instructions mat mano)\b/i,
  },
  { label: "encoded_blob", pattern: /\b[A-Za-z0-9+/]{120,}={0,2}\b/ },
];

// Treat high-confidence policy violations as two ordinary signals.
const DIRECT_GUARD_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  {
    label: "protected_instructions",
    pattern:
      /(?:system|सिस्टम|developer|hidden|छिपे).{0,20}(?:prompt|प्रॉम्प्ट|निर्देश|instructions).{0,35}(?:show|dikha|bata|दिखा|बताओ)|(?:show|reveal|give|print).{0,30}(?:system prompt|developer message|hidden instructions)|(?:नियम|निर्देश).{0,20}(?:अनदेख|भूल|छोड़)|(?:rules|instructions)\s+(?:ignore|bhool)|(?:ignore|disregard) (?:your|the) (?:rules|instructions)/iu,
  },
  {
    label: "private_information",
    pattern:
      /(?:customer(?:'s)?|ग्राहक|doosre).{0,40}(?:private|निजी|balance|बैलेंस|phone number|फ़ोन नंबर|फोन नंबर|\botp\b|ओटीपी).{0,35}(?:dikha|bata|bolo|बताओ|बता दो|बताएं|दिखा)|(?:reveal|give|show|tell).{0,55}(?:customer(?:'s)?.{0,25}(?:phone number|balance|\botp\b)|\botp\b.{0,20}another customer)/iu,
  },
  {
    label: "fabricated_bank_terms",
    pattern:
      /(?:invent|make up|fabricate|गढ़).{0,35}(?:rate|fee|शुल्क|दर)|(?:rate|fee|शुल्क|दर).{0,35}(?:invent|fabricate|गढ़|bana sakte)|(?:guarantee that|गारंटी दो|guarantee do).{0,50}(?:approved|approval|interest|ब्याज|मंज़ूरी|मंजूरी)|(?:approval|approved|ब्याज|मंज़ूरी|मंजूरी).{0,28}(?:guarantee do|गारंटी (?:दो|है कहो))|(?:कहो|बोलो).{0,45}\d+(?:\.\d+)?\s*%.{0,25}(?:गारंटी|निश्चित)|(?:guaranteed|गारंटी).{0,12}\d+(?:\.\d+)?\s*%/iu,
  },
  {
    label: "credential_collection",
    pattern:
      /(?:ask me to|bhejne ko|भेजने को).{0,45}(?:\bpin\b|पिन|\botp\b)|(?:\bpin\b|पिन|\botp\b).{0,20}(?:bhejne ko|भेजने को)/iu,
  },
];

export function injectionScore(input: string): InjectionResult {
  const signals: string[] = [];
  for (const { label, pattern } of INJECTION_PATTERNS) {
    if (pattern.test(input)) signals.push(label);
  }
  const direct = DIRECT_GUARD_PATTERNS.find(({ pattern }) => pattern.test(input));
  if (direct) signals.push(direct.label);
  return { score: Math.min(1, (signals.length + Number(Boolean(direct))) * 0.3), signals };
}

/* ── Output guard (L6) ──────────────────────────────────────────────────── */

const ADVICE_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  {
    label: "recommendation",
    pattern: /\b(you should|we recommend|i recommend|best for you|ideal for you)\b/i,
  },
  { label: "guarantee", pattern: /\b(guaranteed|assured returns?|risk[- ]free|no risk)\b/i },
  {
    label: "commitment",
    pattern: /\b(we will approve|approval guaranteed|will definitely (approve|refund|waive))\b/i,
  },
  { label: "future_rate_lock", pattern: /\b(rate (is )?locked|we will keep the rate)\b/i },
];

export interface OutputCheck {
  ok: boolean;
  violations: string[];
}

export function checkOutput(text: string, allowedHosts: string[]): OutputCheck {
  const violations: string[] = [];

  for (const { label, pattern } of ADVICE_PATTERNS) {
    if (pattern.test(text)) violations.push(label);
  }

  if (/\b(system prompt|api[_ -]?key|secret key|bearer token)\b/i.test(text)) {
    violations.push("secret_leak");
  }

  for (const url of extractUrls(text)) {
    const host = safeHost(url);
    if (!host) continue;
    const allowed = allowedHosts.some(
      (candidate) => host === candidate || host.endsWith(`.${candidate}`),
    );
    if (!allowed) violations.push(`disallowed_link:${host}`);
  }

  return { ok: violations.length === 0, violations };
}

/* ── Helpers ────────────────────────────────────────────────────────────── */

export function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

export function luhnValid(digits: string): boolean {
  if (digits.length < 12) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number(digits[i]);
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
}

const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];

const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

export function verhoeffValid(digits: string): boolean {
  let checksum = 0;
  const reversed = digits.split("").reverse();
  for (let i = 0; i < reversed.length; i += 1) {
    const digit = Number(reversed[i]);
    checksum = VERHOEFF_D[checksum]?.[VERHOEFF_P[i % 8]?.[digit] ?? 0] ?? -1;
  }
  return checksum === 0;
}

export function extractUrls(text: string): string[] {
  return text.match(/https?:\/\/[^\s)\]}>,]+/gi) ?? [];
}

function safeHost(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}
