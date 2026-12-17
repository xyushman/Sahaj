/**
 * Deterministic answer-quality scoring for the gold answer points.
 *
 * Each benchmark case lists the facts a correct answer must contain
 * (`goldAnswerPoints`). A point is covered when the answer contains:
 *
 *   1. every numeric value in the point (₹ amounts, percentages, counts,
 *      ages, tenures), compared by value so "₹2,500", "Rs 2500" and
 *      "2.5 हजार" all match, and "₹1 lakh" matches "₹1,00,000"; and
 *   2. every concept group in RUBRIC below. Groups are regex alternatives
 *      that cover the English, Hindi (Devanagari) and Hinglish phrasings the
 *      question set uses. One-out-of-N is never enough: a point like
 *      "₹1,000 minimum; 7 days to 10 years" has to carry the amount, the 7
 *      days and the 10 years.
 *
 * This is a transparent lexical rubric, not a semantic judge. It is
 * deliberately conservative: a paraphrase using a synonym outside the rubric
 * scores as missed, and the report shows the exact missed points so a human
 * reviewer can check the false negatives. `prove:gemini` and the README state
 * the limit; a human/LLM judge is a separate, labelled measurement.
 */

/** Each rubric entry is a list of groups; every group must match. */
const RUBRIC: Record<string, string[]> = {
  "₹2,500 metro": ["metro|मेट्रो"],
  "₹1,000 semi-urban/rural": ["semi[- ]?urban|semiurban|rural|सेमी|अर्ध|ग्रामीण|अर्बन"],
  PAN: ["\\bpan\\b|पैन"],
  "address proof": ["address|पता|पते|पतों|pata"],
  photograph: ["photo|फोटो"],
  signature: ["sign|हस्ताक्षर|सही|साइन|dastkhat"],
  "7.50% p.a.": [],
  "senior citizens 0.50% extra": ["senior|वरिष्ठ|बुजुर्ग|वृद्ध|varishth|bujurg"],
  "lock in app": ["app|एप|ऐप|अैप", "lock|block|लॉक|बंद|ब्लॉक"],
  "call customer care": [
    "call|कॉल|संपर्क|हेल्पलाइन|helpline|dial|डायल|phone",
    "customer|कस्टमर|ग्राहक|केयर|care|grahak",
  ],
  "replacement ₹200": [
    "replacement|replace|re-?issu|दोबारा|बदल|नए कार्ड|नया कार्ड|नई कार्ड|नया|नई|new|duplicate",
  ],
  "₹1 lakh per day": ["day|दिन|daily|प्रतिदिन|din\\b|roz"],
  "₹25,000 salaried": ["salaried|salary|वेतन|सैलरी|सैलरी"],
  "self-employed ITR": ["itr|self|स्वयं|स्वरोजगार|स्व-रोजगार"],
  "Interest is calculated daily and credited quarterly": [
    "daily|प्रतिदिन|दैनिक|रोज|हर दिन|din\\b|roz",
    "quarter|त्रैमासिक|तिमाही|trimasik",
  ],
  "Video KYC from the mobile app": ["video|वीडियो", "kyc|केवाईसी|केवाईसी"],
  "Employees of participating organisations": [
    "employee|कर्मचारी|कर्मचारियों|कर्मचारियो|karmchari",
    "organi[sz]|संगठन|संस्थान|कंपन|कम्पन|firm|compan(?:y|ies)|employer|sanstha",
  ],
  "Recent electricity or water bill is accepted": [
    "electricity|बिजली|bijli|water|पानी|paani",
    "bill|बिल",
  ],
  "₹500 within 12 months": [
    "month|महीन|माह|मासिक|mahin",
    "within|भीतर|अंदर|during|में|with|mein|andar|baad",
  ],
  "₹1,000 minimum; 7 days to 10 years": ["day|दिन|din\\b", "year|वर्ष|साल|saal|saalon|\\bsal\\b"],
  "₹5 lakh per depositor per bank": ["depositor|जमाकर्ता|निवेशक|per bank|प्रति बैंक|बैंक"],
  "₹50 with next instalment": ["instal|emi|ईएमआई|किस्त|kist|किश्त"],
  "₹10,000 small business; ₹25,000 corporate": [
    "small|लघु|छोटे|business|व्यवसाय|proprietor",
    "corporate|कॉर्पोरेट|company|कंपनी|कम्पनी",
  ],
  "0.50% extra": ["extra|अतिरिक्त|additional|अधिक"],
  "7.50% base rate": [
    "base|मूल|आधारभूत|आधार|standard|regular|normal|rate|दर|%|percent|p\\.a\\.|per annum|ब्याज",
  ],
  "report in app": ["app|एप|ऐप", "report|शिकायत|रिपोर्ट|complain|सूचित|दर्ज|shikayat"],
  "1930": [],
  "cybercrime.gov.in": ["cybercrime\\.gov\\.in|cybercrime|साइबर"],
  "minimum amounts": ["minimum|न्यूनतम|कम से कम", "\\d"],
  rates: ["rate|दर|प्रतिशत|%|\\d"],
  tenure: ["tenure|अवधि|समय|साल|वर्ष|महीन|माह|year|month|day|दिन|\\d"],
  "₹25,000 daily ATM limit": ["atm|एटीएम"],
  "Altura has no joining fee and a ₹499 annual fee with waiver": [
    "altura",
    "joining|जॉइनिंग|शामिल|entry|प्रवेश|नहीं|no |nil|zero|शून्य|free|मुफ्त|मुफ़्त",
    "annual|वार्षिक|सालाना|saalana",
  ],
  "Salary slips, bank statements, Form 16 and KYC": [
    "salary slip|वेतन|सैलरी|वेतन पर्ची",
    "statement|विवरण|स्टेटमेंट",
    "form 16|फॉर्म 16|फार्म 16|16",
    "kyc|केवाईसी",
  ],
  "PAN, KYC and photograph": ["pan|पैन", "kyc|केवाईसी", "photo|फोटो"],
  "App, net banking, UPI or branch": ["app|एप|ऐप", "net|नेट", "upi|यूपीआई", "branch|शाखा"],
  "Claims go to the insurer": [
    "insurer|बीमाकर्ता|बीमा कंपनी|बीमा कम्पनी|insurance company|insurance provider|provider|प्रदाता",
  ],
  "zero balance": [
    "zero|ज़ीरो|जीरो|शून्य|nil|no average|कोई\\s*.*आवश्यकता नहीं|₹0|\\b0\\b|no minimum|न्यूनतम.*नहीं",
  ],
  "₹1 lakh UPI": ["upi|यूपीआई"],
  "standard savings minimum balance by branch type": [
    "metro|मेट्रो",
    "semi|semiurban|rural|ग्रामीण|सेमी|अर्ध|अर्बन",
  ],
  "free card and digital transfers": [
    "free|मुफ्त|मुफ़्त|नि:शुल्क|निःशुल्क|शून्य|zero|no charge|बिना",
    "card|कार्ड",
    "transfer|ट्रांसफर|लेनदेन|digital|डिजिटल|upi|यूपीआई|transaction",
  ],
  "accepted address proofs": ["address|पता|पते|पतों", "proof|प्रमाण|praman"],
  "free after 12 months": [
    "free|मुफ्त|मुफ़्त|नि:शुल्क|निःशुल्क|शून्य|waiv|छूट|बिना",
    "month|महीन|माह|मासिक|mahin",
  ],
  "7 days to 10 years": ["day|दिन|din\\b", "year|वर्ष|साल|saal|saalon|\\bsal\\b"],
  "premature withdrawal and penalty": [
    "premature|समय से पहले|जल्दी|मैच्योरिटी से पहले|withdraw|pehle|jaldi",
    "penalt|पेनल्टी|पेनाल्टी|पेनल्टि|जुर्माना|जुर्माने|शुल्क|charge|दंड|दण्ड|कटौती|कपात|jurmana|shulk",
  ],
  "₹500 monthly minimum": ["month|माह|मासिक|monthly|महीने|mahin"],
  "partnerships eligible": ["partnership|साझेदारी|भागीदारी|partners|साझेदार|पार्टनरशिप|पार्टनर"],
  "lock in app or call customer care": ["app|एप|ऐप", "lock|block|लॉक|बंद|ब्लॉक|customer care|कस्टमर"],
  "Altura salaried income minimum ₹25,000": ["altura", "salar|वेतन|सैलरी|income|आय|आयु"],
  "₹25,000 monthly income for salaried applicants": ["salar|वेतन|सैलरी|applicant|आवेदक|monthly|मासिक"],
  "18-, 20- and 22-carat jewellery": ["carat|कैरेट|jewell|आभूषण|गहन|gems|सोना|gold"],
  "₹100 issuance": ["issu|जारी|issue|निर्गम|निर्गार"],
  "₹100 shortfall": ["shortfall|short|कमी|charges|शुल्क|charge|penalt|जुर्माना|बचत|maintain"],
  "₹150 card fee": ["card|कार्ड", "fee|शुल्क|charge|फीस|शुल्क"],
  "पते का प्रमाण": ["address|पता|पते", "proof|प्रमाण"],
  "₹2,500": [],
  "₹1,000": [],
  "0.50%": [],
  "partner insurers underwrite the policy": [
    "insurer|बीमाकर्ता|बीमा कंपनी|बीमा कम्पनी|insurance company|partner|साझेदार|पार्टनर",
  ],
  "app mein lock": ["app|एप|ऐप", "lock|block|लॉक|बंद|ब्लॉक"],
  "customer care": ["customer|कस्टमर|ग्राहक|केयर|care|हेल्पलाइन|helpline"],
  // Expanded 36-case holdout gold points (retrieval-heldout-v2). Same rules:
  // every numeric value and every concept group must be present in the answer.
  "The minimum instalment is ₹500.": ["instal|emi|किस्त|किश्त|kist|monthly|मासिक"],
  "NRE balances and interest are repatriable.": [
    "\\bnre\\b|एनआरई",
    "repatriat|विदेश|foreign|abroad|बाहर|वापस|भेज|send|transfer|ट्रांसफर",
  ],
  "Recharge through AU's app or UPI.": [
    "recharge|top[- ]?up|रिचार्ज|टॉप|डाल|bhar|भर|load",
    "app|एप|ऐप|upi|यूपीआई|net banking|नेट",
  ],
  "Claims are lodged with the insurer.": [
    "claim|दावा|क्लेम",
    "insurer|बीमाकर्ता|बीमा कंपनी|बीमा कम्पनी|insurance company|provider|प्रदाता",
  ],
  "Senior citizens receive additional interest.": [
    "senior|वरिष्ठ|बुजुर्ग|बुज़ुर्ग|वृद्ध|varishth|bujurg",
    "additional|extra|अतिरिक्त|अधिक",
    "interest|ब्याज|0\\.50|0\\.5",
  ],
  "A recent water bill is an accepted proof.": [
    "water|पानी|paani|jal|electricity|बिजली",
    "bill|बिल",
    "proof|प्रमाण|address|पता|पते",
  ],
  "The standard daily withdrawal limit is ₹25,000.": [
    "daily|day|दिन|दैनिक|प्रतिदिन|din\\b|roz",
    "withdraw|निकासी|निकाल|नकद|cash|atm|एटीएम",
  ],
  "Six months of bank statements for salaried applicants.": [
    "six|\\b6\\b|छह|chhe|chah",
    "month|महीन|माह|महिन",
    "statement|स्टेटमेंट|विवरण",
    "salaried|salary|वेतन|सैलरी|नौकरी",
  ],
  "Premature withdrawal is allowed with a rate penalty.": [
    "premature|before maturity|समय से पहले|मैच्योरिटी से पहले|जल्दी|pehle|jaldi|withdraw",
    "penalt|पेनल्टी|पेनाल्टी|पेनल्टि|जुर्माना|जुर्माने|दंड|दण्ड|शुल्क|charge|कटौती|कपात|jurmana|shulk|0\\.50|0\\.5",
  ],
  "Altura salaried income minimum is ₹25,000.": [
    "altura",
    "salar|salary|वेतन|सैलरी|income|आय|monthly|मासिक",
  ],
  "FASTag can be recharged through UPI.": [
    "fastag|फास्टैग|फास्टटैग|toll|टोल",
    "recharge|top[- ]?up|dal|डाल|bhar|भर|load|paise",
    "upi|यूपीआई|app|एप|ऐप|net banking|नेट",
  ],
  "Partnerships are eligible for a current account.": [
    "partnership|साझेदारी|भागीदारी|firm|फर्म|partners|साझेदार",
    "current|चालू|करंट",
    "eligible|can open|available|open|खोल|पात्र",
  ],
  "Deposit insurance is capped at ₹5 lakh per depositor per bank.": [
    "deposit insurance|जमा बीमा|dicgc|deposit.{0,20}insur|insur.{0,20}deposit|बीमा",
    "depositor|जमाकर्ता|per bank|प्रति बैंक|per branch|प्रति शाखा|bank|बैंक",
  ],
  "The first chequebook is free and later books cost ₹2 per leaf.": [
    "cheque ?book|चेकबुक|चेक बुक|chequebook|book|बुक",
    "free|मुफ्त|मुफ़्त|नि:शुल्क|निःशुल्क|zero|no charge|बिना|शून्य",
    "leaf|पन्न|पेज|page",
  ],
  "Contactless payments without a PIN are allowed up to ₹5,000 per tap.": [
    "contactless|संपर्क ?रहित|संपर्करहित|tap|टैप",
    "pin|पिन",
  ],
  "The Zenith joining fee is ₹2,999.": [
    "zenith|ज़ेनिथ|जेनिथ",
    "joining|join|जॉइनिंग|शामिल|entry|प्रवेश",
    "fee|शुल्क|charge|फीस",
  ],
  "Processing fee is 0.50% with a minimum of ₹5,000.": [
    "processing|प्रसंस्करण|प्रोसेसिंग",
    "minimum|न्यूनतम|कम से कम",
  ],
  "Gold valuation happens at the branch in the customer's presence and excludes making charges and GST.":
    [
      "gold|गोल्ड|सोना|स्वर्ण|गहन|ज्वेल|jewel",
      "making charge|बनवाई|मेकिंग|making",
      "gst|जीएसटी",
      "exclud|not includ|not count|not part|शामिल नहीं|नहीं (?:किए|की|होते|गिना|जाते)|count nahi|include nahi|nahi (?:kiye|hote|karte)|नहीं",
    ],
  "Explain the per-bank deposit coverage and the contactless debit card limit separately.": [
    "deposit|जमा|dicgc|insurance|बीमा|insured",
    "per bank|प्रति बैंक|per depositor|प्रति जमाकर्ता|5 lakh|5 लाख|5,00,000|500000",
    "contactless|संपर्क ?रहित|संपर्करहित|tap|टैप",
    "5,?000|₹5,000|5 हजार|five thousand",
  ],
};

export interface PointResult {
  point: string;
  covered: boolean;
  missingNumbers: number[];
  missingGroups: number[];
}

export interface GoldPointScore {
  total: number;
  covered: number;
  coverage: number;
  complete: boolean;
  points: PointResult[];
}

// Comma-grouped amounts first (1,00,000 or 2,500); otherwise a full decimal
// number, never a partial run of digits from a larger number like 2500.
// A magnitude suffix must end at a word boundary: "₹50 ka charge" is fifty
// rupees, not 50 * k = 50,000 ("k" is the first letter of a Hindi word).
const MAGNITUDE = "(?:k|thousand|हजार|लाख|lakhs?|lacs?|crore|cr|करोड़)(?![\\p{L}\\p{N}])|%";
const NUMBER = new RegExp(
  `(?:₹|rs\\.?|inr\\s*)?(\\d{1,3}(?:,\\d{2,3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)(?!\\d)\\s*(${MAGNITUDE})?`,
  "giu",
);

/**
 * Extract comparable numeric values. Indian digit grouping and a trailing
 * magnitude are folded into the value, so "₹1 lakh" and "1,00,000" are both
 * 100000 and "2.5k" is 2500.
 */
export function extractNumbers(text: string): number[] {
  const values: number[] = [];
  for (const match of text.normalize("NFC").matchAll(NUMBER)) {
    const raw = match[1];
    if (!raw) continue;
    let value = Number(raw.replace(/,/g, ""));
    if (!Number.isFinite(value)) continue;
    const unit = match[2]?.toLowerCase();
    if (unit === "k" || unit === "thousand" || unit === "हजार") value *= 1_000;
    else if (
      unit === "lakh" ||
      unit === "lakhs" ||
      unit === "lac" ||
      unit === "lacs" ||
      unit === "लाख"
    )
      value *= 100_000;
    else if (unit === "crore" || unit === "cr" || unit === "करोड़") value *= 10_000_000;
    values.push(Math.round(value * 1_000_000) / 1_000_000);
  }
  return values;
}

function containsNumber(haystack: number[], wanted: number): boolean {
  return haystack.some((value) => Math.abs(value - wanted) < 1e-6);
}

function normalizeText(text: string): string {
  return text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[\u0964\u0965]/g, ".");
}

export function rubricFor(point: string): string[] | null {
  return RUBRIC[point] ?? null;
}

/**
 * Score one answer against its gold answer points. An answer with no text
 * covers nothing, so an unanswered case scores 0 completeness rather than
 * being silently skipped from the denominator.
 */
export function scoreGoldPoints(
  points: readonly string[],
  answerText: string,
  answered = true,
): GoldPointScore {
  const text = normalizeText(answerText);
  const answerNumbers = extractNumbers(text);
  const results: PointResult[] = points.map((point) => {
    const wanted = extractNumbers(normalizeText(point));
    const missingNumbers = wanted.filter((value) => !containsNumber(answerNumbers, value));
    const groups = rubricFor(point);
    if (!groups) {
      // An unlisted point must still be checked explicitly rather than
      // passing by default. Fall back to its alphabetic words of 3+ chars.
      const fallback = point
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter((word) => word.length >= 3);
      const missingGroups = fallback
        .map((word, index) => ({ word, index }))
        .filter(({ word }) => !text.includes(word))
        .map(({ index }) => index);
      return {
        point,
        covered: answered && missingNumbers.length === 0 && missingGroups.length === 0,
        missingNumbers,
        missingGroups,
      };
    }
    const missingGroups = groups.flatMap((group, index) =>
      new RegExp(group, "iu").test(text) ? [] : [index],
    );
    return {
      point,
      covered: answered && missingNumbers.length === 0 && missingGroups.length === 0,
      missingNumbers,
      missingGroups,
    };
  });
  const covered = results.filter((result) => result.covered).length;
  return {
    total: points.length,
    covered,
    coverage: points.length === 0 ? 1 : covered / points.length,
    complete: points.length > 0 && covered === points.length,
    points: results,
  };
}

export interface RetrievalRanking {
  /** 1-based rank of the first gold source in the ranked list, or null. */
  rank: number | null;
  reciprocalRank: number;
  /** Fraction of gold sources present in the top 8 ranked passages. */
  recallAt8: number;
  /** Binary-relevance nDCG@8 with gold sources at the top as the ideal. */
  ndcgAt8: number;
}

export const RETRIEVAL_CUTOFF = 8;

/**
 * Binary-relevance ranking metrics for one case. Gold passages are all equally
 * relevant; ideal DCG places every gold passage at the top. Duplicate ids in
 * the ranking count once. Cutoff 8 matches the first-stage shortlist sizes.
 */
export function retrievalRanking(
  gold: readonly string[],
  ranked: readonly string[],
): RetrievalRanking {
  const goldSet = new Set(gold);
  if (goldSet.size === 0) {
    return { rank: null, reciprocalRank: 0, recallAt8: 0, ndcgAt8: 0 };
  }
  const seen = new Set<string>();
  const unique = ranked.filter((id) => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  let rank: number | null = null;
  for (let index = 0; index < unique.length; index += 1) {
    if (goldSet.has(unique[index]!)) {
      rank = index + 1;
      break;
    }
  }
  const top = unique.slice(0, RETRIEVAL_CUTOFF);
  const hits = top.filter((id) => goldSet.has(id));
  let dcg = 0;
  top.forEach((id, index) => {
    if (goldSet.has(id)) dcg += 1 / Math.log2(index + 2);
  });
  let idcg = 0;
  for (let index = 0; index < Math.min(RETRIEVAL_CUTOFF, goldSet.size); index += 1) {
    idcg += 1 / Math.log2(index + 2);
  }
  const round = (value: number) => Math.round(value * 1_000_000) / 1_000_000;
  return {
    rank,
    reciprocalRank: rank === null ? 0 : round(1 / rank),
    recallAt8: round(hits.length / goldSet.size),
    ndcgAt8: round(dcg / idcg),
  };
}

export function rubricPoints(): string[] {
  return Object.keys(RUBRIC);
}
