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
  custmer: "customer",
  aplly: "apply",
  aply: "apply",
  diposit: "deposit",
  depost: "deposit",
  curent: "current",
  salry: "salary",
  digtal: "digital",
  crdit: "credit",
  cliam: "claim",
  adres: "address",
  withdrawl: "withdrawal",
  insurnce: "insurance",
  instalmnt: "instalment",
  installment: "instalment",
};

const LOCAL_TERMS: Record<string, string[]> = {
  "सावधि जमा": ["fixed deposit"],
  एफडी: ["fixed deposit"],
  "फ़िक्स्ड डिपॉज़िट": ["fixed deposit"],
  "आवर्ती जमा": ["recurring deposit"],
  आरडी: ["recurring deposit"],
  "चालू खाता": ["current account"],
  "चालू खाते": ["current account"],
  "वेतन खाता": ["salary account"],
  वेतनभोगी: ["salaried"],
  "नकद निकासी": ["cash withdrawal"],
  एटीएम: ["atm"],
  "अग्रिम निकासी": ["premature withdrawal"],
  किस्त: ["instalment"],
  क़िस्त: ["instalment"],
  "पते का प्रमाण": ["address proof"],
  "पता प्रमाण": ["address proof"],
  "बिजली का बिल": ["electricity bill"],
  देय: ["payable"],
  पात्रता: ["eligibility"],
  "खाता बंद": ["account closure"],
  रकम: ["amount"],
  "स्वास्थ्य बीमा": ["health insurance"],
  दावा: ["claim"],
  क्लेम: ["claim"],
  फास्टैग: ["fastag"],
  रिचार्ज: ["recharge"],
  जारी: ["issue issuance"],
  "शून्य बैलेंस": ["zero balance"],
  "न्यूनतम शेष": ["minimum balance"],
  "होम लोन": ["home loan"],
  "गोल्ड लोन": ["gold loan"],
  "पर्सनल लोन": ["personal loan"],
  "क्रेडिट कार्ड": ["credit card"],
  "डेबिट कार्ड": ["debit card"],
  अल्टुरा: ["altura"],
  "बचत खात": ["savings account"],
  लोन: ["loan"],
  यूपीआई: ["upi"],
  तिमाही: ["quarterly"],
  वार्षिक: ["annual"],
  मासिक: ["monthly"],
  कारोबार: ["business"],
  आय: ["income"],
  साझेदारी: ["partnership"],
  कागज़: ["documents"],
  कागज: ["documents"],
  पैन: ["pan"],
  फोटोग्राफ: ["photograph"],
  kist: ["instalment"],
  "bijli ka bill": ["electricity bill"],
  pata: ["address"],
  tankhwa: ["salary"],
  salarid: ["salaried"],
  "band karne": ["closure"],
  nikasi: ["withdrawal"],
  sonay: ["gold"],
  kagaz: ["documents"],
  "jama beema": ["deposit insurance"],
};

const SYNONYM_TOKENS = Object.entries({ ...QUERY_SYNONYMS, ...LOCAL_TERMS }).map(
  ([source, targets]) => ({
    key: words(source).join(" "),
    targets,
  }),
);

export function normalizeQuery(input: string): NormalizedQuery {
  const original = input.trim();
  const lowered = correctTypos(
    input
      .toLowerCase()
      .normalize("NFKC")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[’‘]/g, "'"),
  );

  const extra: string[] = [];
  const normalized = lowered;

  const normalizedWords = ` ${words(normalized).join(" ")} `;
  for (const { key, targets } of SYNONYM_TOKENS) {
    if (normalizedWords.includes(` ${key} `)) extra.push(...targets);
  }

  const domainExpansions: Array<[RegExp, string[]]> = [
    [
      /\bminimum balance\b|\bamb\b|\baverage monthly balance\b/,
      ["minimum balance", "average monthly balance"],
    ],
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
  const expandedTokens = [...new Set(expanded.filter((token) => !EN_STOPWORDS.has(token)))].slice(
    0,
    48,
  );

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

function words(text: string): string[] {
  return (
    text
      .toLowerCase()
      .normalize("NFC")
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
  );
}

export function tokenize(text: string): string[] {
  return words(text)
    .filter((token) => token.length > 1)
    .map(stem);
}

/** Conservative suffix stripping — enough for account/accounts, fee/fees. */
export function stem(token: string): string {
  if (token.length <= 4) return token;
  if (token.endsWith("ies") && token.length > 5) return `${token.slice(0, -3)}y`;
  if (/(?:ss|sh|ch|x|z)es$/u.test(token)) return token.slice(0, -2);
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
