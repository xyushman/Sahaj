import { EN_STOPWORDS, QUERY_SYNONYMS } from "@sahaj/corpus";

export interface NormalizedQuery {
  original: string;
  normalized: string;
  tokens: string[];
  expandedTokens: string[];
  expandedText: string;
  hasDevanagari: boolean;
  isShort: boolean;
}

/**
 * Normalises English, Hindi and Hinglish into one retrieval vocabulary.
 * Hinglish is not transliterated wholesale — a curated dictionary maps the
 * banking terms that actually appear in user questions, which is safer and
 * more predictable than a generic transliterator.
 */
/** Common chat misspellings. Corrected before synonyms so typos still retrieve. */
const COMMON_TYPOS: Record<string, string> = {
  wat: "what",
  wats: "what",
  wht: "what",
  r: "are",
  u: "you",
  ur: "your",
  chrges: "charges",
  chrge: "charge",
  chrg: "charge",
  savngs: "savings",
  savng: "savings",
  savinngs: "savings",
  acount: "account",
  acoount: "account",
  accnt: "account",
  balnce: "balance",
  intrest: "interest",
  intrst: "interest",
  minmum: "minimum",
  docmnts: "documents",
  bloc: "block",
  blok: "block",
  limt: "limit",
  crd: "card",
  lons: "loans",
  lon: "loan",
  insurnce: "insurance",
  custmer: "customer",
  aplly: "apply",
  aply: "apply",
};

export function normalizeQuery(input: string): NormalizedQuery {
  const original = input.trim();
  const lowered = correctTypos(
    input
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[’‘]/g, "'"),
  );

  const extra: string[] = [];
  const normalized = lowered;

  for (const [source, targets] of Object.entries(QUERY_SYNONYMS)) {
    if (!source.includes(" ") && normalized.includes(source)) {
      extra.push(...targets);
    } else if (source.includes(" ") && normalized.includes(source)) {
      extra.push(...targets);
    }
  }

  const domainExpansions: Array<[RegExp, string[]]> = [
    [/\bminimum balance\b|\bamb\b|\baverage monthly balance\b/, ["minimum balance", "average monthly balance"]],
    [/\bcharges?\b|\bfees?\b/, ["charges", "fees", "schedule of charges"]],
    [/\bdocs?\b|\bdocuments?\b|\bkyc\b/, ["documents", "kyc"]],
    [/\brates?\b|\binterest\b/, ["interest", "rate"]],
    [/\bblock\b|\blocks?\b|\bhotlist\b/, ["block", "lost card"]],
    [/\bclose\b|\bclosure\b/, ["closure", "close account"]],
    [/\bsenior citizens?\b|\bsenior\b/, ["senior citizen"]],
    [/\bupi\b|\bphonepe\b|\bgpay\b|\bgoogle pay\b/, ["upi", "digital payments"]],
    [
      /\b(tricked|scam|scammed|cheated|fraud|fraudulent|phishing)\b/,
      ["fraud", "report", "unauthorised transaction"],
    ],
    [/\bfd\b|\bfixed deposits?\b/, ["fixed deposit", "fd"]],
    [/\brd\b|\brecurring deposits?\b/, ["recurring deposit", "rd"]],
    [/\bnri\b|\bnre\b|\bnro\b/, ["nri", "nre", "nro"]],
    [/\bhome loan\b|\bhousing loan\b/, ["home loan"]],
    [/\bpersonal loan\b/, ["personal loan"]],
    [/\bgold loan\b/, ["gold loan"]],
  ];
  for (const [pattern, targets] of domainExpansions) {
    if (pattern.test(normalized)) extra.push(...targets);
  }

  const tokens = tokenize(normalized);
  const expanded = [...tokens, ...extra.flatMap((term) => tokenize(term))];
  const expandedTokens = [...new Set(expanded.filter((token) => !EN_STOPWORDS.has(token)))];

  return {
    original,
    normalized: expandedTokens.join(" "),
    tokens,
    expandedTokens,
    expandedText: `${normalized} ${extra.join(" ")}`,
    hasDevanagari: /[\u0900-\u097F]/.test(original),
    isShort: tokens.length <= 4,
  };
}

function correctTypos(text: string): string {
  return text.replace(/\b[\p{L}]+\b/gu, (word) => COMMON_TYPOS[word] ?? word);
}

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter((token) => token.length > 1)
    .map(stem);
}

/** Conservative suffix stripping — enough for account/accounts, fee/fees. */
export function stem(token: string): string {
  if (token.length <= 4) return token;
  if (token.endsWith("ies") && token.length > 5) return `${token.slice(0, -3)}y`;
  if (token.endsWith("es") && token.length > 5) return token.slice(0, -2);
  if (token.endsWith("s") && !token.endsWith("ss")) return token.slice(0, -1);
  return token;
}

/** Common English filler that should never drive a citation match. */
export const ANSWER_STOPWORDS = new Set([
  ...EN_STOPWORDS,
  "according",
  "official",
  "source",
  "published",
  "current",
  "position",
  "relevant",
  "also",
  "details",
  "information",
  "page",
  "bank",
  "website",
  "given",
  "here",
  "same",
  "may",
  "must",
  "per",
  "annum",
  "applicable",
  "subject",
  "change",
  "shown",
]);

export function contentTokens(text: string): string[] {
  return tokenize(text).filter((token) => !ANSWER_STOPWORDS.has(token) && token.length > 2);
}
