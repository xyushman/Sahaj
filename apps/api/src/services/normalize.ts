import { EN_STOPWORDS, QUERY_SYNONYMS, allChunks, pageForChunk } from "@sahaj/corpus";

export interface NormalizedQuery {
  original: string;
  normalized: string;
  tokens: string[];
  expandedTokens: string[];
  /** Expanded tokens that also occur in the indexed corpus, for FTS/BM25. */
  matchTokens: string[];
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
  closur: "closure",
  closre: "closure",
  closng: "closing",
  cancl: "cancel",
  savngs: "savings",
  savng: "savings",
  savinngs: "savings",
  bacht: "bachat",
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
  wen: "when",
  creditd: "credit",
  fastg: "fastag",
  rechrg: "recharge",
  shulk: "charges",
};

const LOCAL_TERMS: Record<string, string[]> = {
  "औसत मासिक शेष": ["average monthly balance"],
  "औसत मासिक बैलेंस": ["average monthly balance"],
  "जमा बीमा": ["deposit insurance"],
  "समय से पहले निकासी": ["premature withdrawal"],
  "पते के प्रमाण": ["address proof"],
  "निवास प्रमाण": ["address proof"],
  "पूरा केवाईसी": ["full kyc"],
  "बकाया राशि": ["outstanding balance"],
  "परिपक्वता से पहले": ["premature withdrawal"],
  "वार्षिक शुल्क": ["annual fee"],
  "चेक बुक": ["cheque book"],
  चेकबुक: ["cheque book"],
  chequebook: ["cheque book"],
  checkbook: ["cheque book"],
  "ghar ke loan": ["home loan"],
  "ghar ka loan": ["home loan"],
  पहली: ["first"],
  pehli: ["first"],
  pehla: ["first"],
  doosri: ["second"],
  "चुकौती की अवधि": ["repayment tenure"],
  "कार्ड की सीमा": ["card limit"],
  "सावधि जमा": ["fixed deposit"],
  एफडी: ["fixed deposit"],
  "फ़िक्स्ड डिपॉज़िट": ["fixed deposit"],
  "आवर्ती जमा": ["recurring deposit"],
  आरडी: ["recurring deposit"],
  "चालू खाता": ["current account"],
  "चालू खाते": ["current account"],
  "चालू खात": ["current account"],
  "वेतन खाता": ["salary account"],
  "वेतन खात": ["salary account"],
  बैलेन्स: ["balance"],
  बैलेंस: ["balance"],
  बीम: ["insurance"],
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
  "न्यूनतम शेष": ["minimum balance", "average monthly balance"],
  "न्यूनतम बैलेंस": ["minimum balance", "average monthly balance"],
  "न्यूनतम बैलेन्स": ["minimum balance", "average monthly balance"],
  "होम लोन": ["home loan"],
  "गोल्ड लोन": ["gold loan"],
  "पर्सनल लोन": ["personal loan"],
  "क्रेडिट कार्ड": ["credit card"],
  "डेबिट कार्ड": ["debit card"],
  अल्टुरा: ["altura"],
  "बचत खात": ["savings account"],
  "बचत खाते": ["savings account"],
  "बचत खाता": ["savings account"],
  "ब्याज कब जमा": ["interest credited crediting"],
  "ब्याज़ कब जमा": ["interest credited crediting"],
  "interest kab credit": ["interest credited crediting"],
  "सुविधाएँ": ["benefits features"],
  "सुविधाएं": ["benefits features"],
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
  // Single Hindi/Hinglish domain words that users actually type. Without these
  // the unknown-term check flags every ordinary Hindi question.
  ब्याज: ["interest"],
  ब्याज़: ["interest"],
  शुल्क: ["charges fees"],
  शुल्कों: ["charges fees"],
  वेतन: ["salary"],
  वेतनमान: ["salary"],
  खात: ["account"],
  चालू: ["current"],
  बैलन्स: ["balance"],
  कागजात: ["documents"],
  कागज़ात: ["documents"],
  कागजत: ["documents"],
  कागज़त: ["documents"],
  सुविधा: ["benefits", "facility"],
  प्रमाण: ["proof", "documents"],
  प्रमाणों: ["proof", "documents"],
  पते: ["address"],
  पतों: ["address"],
  किसे: ["eligible", "eligibility"],
  किसको: ["eligible", "eligibility"],
  जम: ["credited"],
  paperwork: ["documents"],
  papers: ["documents"],
  eligible: ["eligibility"],
  eligibility: ["eligible"],
  सीमा: ["limit"],
  निकासी: ["withdrawal"],
  जमा: ["deposit"],
  खाता: ["account"],
  खाते: ["account"],
  कार्ड: ["card"],
  ऋण: ["loan"],
  बीमा: ["insurance"],
  दर: ["rate"],
  शेष: ["balance"],
  न्यूनतम: ["minimum"],
  नयूनतम: ["minimum"],
  शाखा: ["branch"],
  ग्राहक: ["customer"],
  प्रक्रिया: ["process"],
  दस्तावेज़: ["documents"],
  दस्तावेज: ["documents"],
  बंद: ["closure"],
  बंदी: ["closure"],
  अवधि: ["tenure"],
  परिपक्वता: ["maturity"],
  प्रीमियम: ["premium"],
  निपटान: ["settlement"],
  स्थानांतरण: ["transfer"],
  भुगतान: ["payment"],
  आवेदन: ["application"],
  स्वीकृति: ["approval"],
  गारंटी: ["guarantee"],
  अनुमति: ["permission"],
  suvidha: ["facility"],
  shulk: ["charges fees"],
  charge: ["cost"],
  issue: ["issuance"],
  seema: ["limit"],
  jama: ["deposit"],
  khata: ["account"],
  karz: ["loan"],
  bima: ["insurance"],
  dar: ["rate"],
  shesh: ["balance"],
  shakha: ["branch"],
  prakriya: ["process"],
  dastavez: ["documents"],
  avadhi: ["tenure"],
  bhugtan: ["payment"],
  aavedan: ["application"],
  सोना: ["gold"],
  कैरेट: ["carat"],
  डिजिटल: ["digital"],
  बैंक: ["bank"],
  कंपनी: ["company"],
  खर्च: ["expense charges"],
  फर्म: ["firm business"],
  अवधियाँ: ["tenure"],
  किश्त: ["instalment"],
  नकद: ["cash"],
  जमाकर्ता: ["depositor"],
  निवेश: ["investment"],
  रिटर्न: ["return"],
  कारोबारी: ["business"],
  फीस: ["fees charges"],
  जॉइनिंग: ["joining"],
  शुलक: ["charges fees"],
};

const SYNONYM_TOKENS = Object.entries({ ...QUERY_SYNONYMS, ...LOCAL_TERMS }).map(
  ([source, targets]) => ({
    key: words(source).join(" "),
    targets,
  }),
);

/**
 * Local words that map onto a known corpus concept. They are "known" for the
 * unknown-entity check even though they never appear in the English source
 * text, because the retriever expands them.
 */
export const LOCAL_TERM_WORDS = new Set<string>([
  ...Object.keys(LOCAL_TERMS).flatMap((source) => words(source)),
  ...Object.keys(QUERY_SYNONYMS).flatMap((source) => words(source)),
]);

const CORPUS_TERMS = buildCorpusTerms();

/**
 * Only tokens that can actually match an indexed page/title/keyword are sent
 * to Postgres FTS. Untranslated Hindi words and conversational fillers used to
 * ride along in an OR query and dilute the ranking.
 */
function buildCorpusTerms(): Set<string> {
  const terms = new Set<string>();
  for (const chunk of allChunks()) {
    const page = pageForChunk(chunk.id);
    const text = `${page?.title ?? ""} ${chunk.heading} ${chunk.text} ${chunk.keywords.join(" ")}`;
    for (const token of tokenize(text)) terms.add(token);
  }
  return terms;
}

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
    [/\bhome loan\b|\bhousing loan\b|\bghar ka loan\b/, ["home loan"]],
    [/\bpersonal loan\b/, ["personal loan"]],
    [/\bgold loan\b/, ["gold loan"]],
    [/(?:^|[\s,.?!])(आवास ऋण|आवास लोन|होम लोन|गृह ऋण)(?=$|[\s,.?!])/u, ["home loan"]],
    // Everyday paraphrases people use instead of the product name. Devanagari
    // alternatives cannot use \b (it is ASCII-only), so they are matched as
    // standalone phrases instead.
    [/\b(buzurg|budzurg|elderly)\b/, ["senior citizen"]],
    [/(?:^|[\s,.?!])(बुज़ुर्ग|बुजुर्ग|वरिष्ठ नागरिक|वरिष्ठ)(?=$|[\s,.?!])/u, ["senior citizen"]],
    [/\b(toll tag|toll|fastag top ?up|top ?up|recharge)\b/, ["fastag", "recharge", "top up"]],
    [/(?:^|[\s,.?!])(रिचार्ज|फास्टैग)(?=$|[\s,.?!])/u, ["fastag", "recharge"]],
    [
      /\b(utility bill|paani ka bill|pani ka bill|bijli ka bill)\b/,
      ["electricity bill", "utility bill", "address proof"],
    ],
    [
      /(?:^|[\s,.?!])(पानी का बिल|पानी बिल|बिजली का बिल|बिजली बिल)(?=$|[\s,.?!])/u,
      ["electricity bill", "utility bill", "address proof"],
    ],
    [
      /\b(partnership|firm|firm ke naam|business account)\b/,
      ["partnership", "firm", "current account", "business"],
    ],
    [/(?:^|[\s,.?!])(साझेदारी|फर्म|व्यापार)(?=$|[\s,.?!])/u, ["partnership", "firm", "business"]],
    [/\b(per day|daily|din mein)\b/, ["daily", "per day", "limit"]],
    [/(?:^|[\s,.?!])(एक दिन में|प्रतिदिन)(?=$|[\s,.?!])/u, ["daily", "per day", "limit"]],
    [/\b(dukhaan|dukan|shop|merchant)\b/, ["business", "current account", "merchant"]],
    [/(?:^|[\s,.?!])(दुकान)(?=$|[\s,.?!])/u, ["business", "current account", "merchant"]],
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
  const matchTokens = expandedTokens
    .filter((token) => !LOCAL_STOPWORDS.has(token) && CORPUS_TERMS.has(token))
    .slice(0, 48);

  return {
    original,
    normalized: expandedTokens.join(" "),
    tokens,
    expandedTokens,
    matchTokens,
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

/**
 * Hindi and Hinglish function words. `EN_STOPWORDS` only covers English, so
 * without this list every Hindi question reports its grammar as unknown
 * entities and the cannot_find guard cannot tell "locker in Patna" from
 * "न्यूनतम शेष कितना है".
 */
export const LOCAL_STOPWORDS = new Set([
  "क्या",
  "में",
  "मे",
  "का",
  "के",
  "की",
  "को",
  "पर",
  "से",
  "है",
  "हैं",
  "हो",
  "होता",
  "होती",
  "होते",
  "और",
  "या",
  "कि",
  "यह",
  "वह",
  "इस",
  "उस",
  "कौन",
  "कितना",
  "कितनी",
  "कितने",
  "कब",
  "कहाँ",
  "कहां",
  "कैसे",
  "क्यों",
  "मिलता",
  "मिलती",
  "मिलते",
  "कर",
  "करने",
  "करना",
  "किया",
  "करें",
  "लिए",
  "बारे",
  "जानकारी",
  "चाहिए",
  "सकता",
  "सकते",
  "सकती",
  "बताइए",
  "बताओ",
  "बताएं",
  "दीजिए",
  "कोई",
  "साथ",
  "अधिक",
  "कम",
  "जो",
  "था",
  "थी",
  "थे",
  "रहा",
  "रही",
  "रहे",
  "गया",
  "गई",
  "गए",
  "अपने",
  "अपना",
  "मुझे",
  "हमें",
  "आप",
  "आपका",
  "आपके",
  "mein",
  "me",
  "ka",
  "ke",
  "ki",
  "ko",
  "par",
  "se",
  "hai",
  "hain",
  "ho",
  "hota",
  "hoti",
  "hotay",
  "kitna",
  "kitni",
  "kitne",
  "kab",
  "kahan",
  "kaise",
  "kyun",
  "kyu",
  "kya",
  "mujhe",
  "humein",
  "hum",
  "aap",
  "aapka",
  "aapke",
  "karo",
  "karein",
  "karna",
  "kiya",
  "liye",
  "baare",
  "jaankari",
  "chahiye",
  "sakta",
  "sakte",
  "batao",
  "bataiye",
  "bata",
  "koi",
  "saath",
  "zyada",
  "kam",
  "jo",
  "tha",
  "thi",
  "the",
  "raha",
  "rahi",
  "rahe",
  "gaya",
  "gayi",
  "gaye",
  "apne",
  "apna",
  "wala",
  "wali",
  "kaun",
  "konsa",
  "kaunsa",
  "kidhar",
  "us",
  "uska",
  "uske",
  "uski",
  "usme",
  "usmein",
  "wo",
  "voh",
  "iska",
  "iske",
  "iski",
  "isme",
  // Grammar and everyday verbs that carry no retrieval signal.
  "पहले",
  "साल",
  "छूट",
  "जाए",
  "रखना",
  "होगा",
  "होगी",
  "होनी",
  "उसमें",
  "हूँ",
  "इसके",
  "उसके",
  "बजाय",
  "बारह",
  "महीने",
  "महीना",
  "बाद",
  "लगता",
  "लगती",
  "चुन",
  "अगर",
  "निकालूँ",
  "निकालना",
  "डालनी",
  "जाने",
  "उसे",
  "करूँ",
  "चलेगा",
  "नया",
  "करवाने",
  "खुद",
  "केसे",
  "खोलें",
  "खोलना",
  "लॉक",
  "पहला",
  "दूसरा",
  "ज्यादा",
  "बहुत",
  "सिर्फ",
  // Hinglish grammar and verb forms.
  "pehle",
  "saal",
  "miss",
  "jaaye",
  "jayega",
  "rakhna",
  "rakh",
  "rakhni",
  "padta",
  "padega",
  "padti",
  "hoon",
  "hu",
  "iski",
  "jagah",
  "kaunse",
  "chalenge",
  "chalega",
  "barah",
  "mahine",
  "mahina",
  "baad",
  "lagegi",
  "lagega",
  "iske",
  "agar",
  "nikalun",
  "nikalna",
  "toh",
  "hoga",
  "hogi",
  "har",
  "kar",
  "sakti",
  "ise",
  "karun",
  "naya",
  "karwane",
  "kese",
  "kholun",
  "kholna",
  "put",
  "every",
  "think",
  "approving",
]);
