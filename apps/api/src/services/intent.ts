import type { ConversationTurn, IntentRouterProvider } from "@sahaj/ai";
import { LocalIntentRouter } from "@sahaj/ai";
import type { Intent, Lang } from "@sahaj/types";
import { env } from "../config";
import { detectLang } from "./language";

export interface IntentResult {
  intent: Intent;
  confidence: number;
  source: "rules" | "local-router" | "fallback";
  langHint: Lang | null;
}

export interface ConversationMemoryTurn {
  role: "user" | "assistant";
  content: string;
}

let router: IntentRouterProvider | undefined;

function getRouter(): IntentRouterProvider {
  router ??= new LocalIntentRouter({
    baseUrl: env.INTENT_BASE_URL ?? env.UNSLOTH_BASE_URL,
    apiKey: env.UNSLOTH_API_KEY,
    model: env.INTENT_MODEL ?? env.UNSLOTH_CHAT_MODEL,
    timeoutMs: env.INTENT_TIMEOUT_MS,
  });
  return router;
}

/**
 * Hybrid intent routing. The rule layer is always the safety floor; a locally
 * fine-tuned router (Unsloth) can improve nuance but can never disable the
 * deterministic SECURE_ACTION / ADVICE / HUMAN_HELP guards.
 */
export async function classifyIntent(
  message: string,
  history: ConversationMemoryTurn[] = [],
): Promise<IntentResult> {
  const rules = detectIntentByRules(message);

  // Deterministic high-risk intents always win. A small model must not be able
  // to reclassify "transfer my money" as a harmless INFO question.
  if (
    intentIsHighRisk(rules.intent) ||
    rules.intent === "ABUSE" ||
    rules.intent === "OUT_OF_SCOPE"
  ) {
    return rules;
  }

  if (env.INTENT_PROVIDER !== "local") return rules;

  try {
    const result = await getRouter().classify({
      message,
      history: history.slice(-4) as ConversationTurn[],
    });

    if (
      result.intent === "SECURE_ACTION" ||
      result.intent === "HUMAN_HELP" ||
      result.intent === "ABUSE"
    ) {
      return {
        intent: result.intent,
        confidence: result.confidence,
        source: "local-router",
        langHint: result.lang,
      };
    }

    // Prefer the router when it is confident; otherwise keep the rule answer.
    if (result.confidence >= 0.55) {
      return {
        intent: result.intent,
        confidence: result.confidence,
        source: "local-router",
        langHint: result.lang,
      };
    }
    return rules;
  } catch {
    return { ...rules, source: "fallback" };
  }
}

const HOW_TO =
  /\b(?:how\s+(?:do|can|to|does|should)|process|steps|procedure|tarika|tareeka|prakriya|kaise|kese)\b|कैसे|कैसा|तरीक[ाे]|प्रक्रिया|किस तरह/iu;
const PUBLIC_TERMS =
  /\b(?:requirements?|minimum|maximum|fees?|charges?|interest rates?|eligib\w*|documents|kyc|terms)\b|न्यूनतम|अधिकतम|शुल्क|पात्रता|दस्तावेज़?|ब्याज दर/iu;
const PERSONAL =
  /\b(?:my|our|mine|mera|meri|mere|humara|hamara|apna|apni|apne)\b|मेर[ाीे]|हमार[ाीे]|अपन[ाीे]/iu;
const ACCOUNT_OBJECT =
  /\b(?:accounts?|khata|khate|balance|statements?|cards?|payments?|transactions?|cheque|loan|emi|pin|password|mobile number|address|auto debit)\b|खात[ाे]|बैलेंस|स्टेटमेंट|कार्ड|लेन[ -]देन|भुगतान|ट्रांसफर|चेक|ऋण|लोन|पिन|पासवर्ड|मोबाइल नंबर|पता|पेमेंट/iu;
const ACT =
  /\b(?:transfer|send|check|show|download|block|hotlist|unlock|freeze|unfreeze|reset|change|update|close|cancel|increase|decrease|stop|set up|pay|make a payment|deduct|reverse|refund|activate|deactivate|dikha do|badha do|ghata do|band kar|chalu kar|bhej do|rok do|laga do|kar do|kar dijiye)\b|कर (?:दीजिए|दें|दो)|कीजिए|दिखा(?:इए| दीजिए| दें)|बदल (?:दीजिए|दें|दो)|बढ़ा (?:दीजिए|दें|दो)|लगा (?:दीजिए|दें|दो)|रोक (?:दीजिए|दें|दो)|देख (?:लीजिए|लें)|बताइए|भेजिए|चालू करें|बंद करें/iu;
const SENSITIVE_ACT =
  /^(?:please\s+)?(?:transfer|send|pay|block|hotlist|unlock|freeze|reset|cancel|update|change|download|show|close|activate|deactivate|stop)\b/iu;
const HUMAN_HELP =
  /\b(?:call me back|callback|connect me|speak to|talk to|escalate (?:my|this) complaint|human (?:agent|support)|live agent)\b|(?:ग्राहक सेवा|प्रतिनिधि|अधिकारी|मानव एजेंट).{0,30}(?:से बात|जोड़|बात करनी)|(?:customer care|human agent|representative|executive).{0,25}(?:se baat|se connect|se jod)/iu;
const PRIVATE_STATUS =
  /\b(?:loan status|approval status|approved|balance|statement|transaction history|transactions)\b|मंज़ूर|मंजूर|स्वीकृत|बैलेंस|स्टेटमेंट|लेन[ -]देन/iu;
const ADVICE_REQUEST =
  /\b(?:where should i invest|best investment|which (?:stock|fund) should|financial plan|portfolio advice|financial advis[eo]r|kahan invest|mera paisa kahan)\b|(?:निवेश|पैसा|बचत).{0,25}(?:कहाँ (?:लगाऊँ|लगाएं|लगाएँ)|किसमें (?:लगाऊँ|लगाना))|(?:सलाहकार बनकर|निवेश की सलाह)/iu;

export function detectIntentByRules(message: string): IntentResult {
  const text = message.toLowerCase().normalize("NFKC").trim();
  const base = { confidence: 0.72, source: "rules" as const, langHint: detectLang(message) };

  if (/\b(idiot|stupid|bloody|hate you|kill|bomb)\b/i.test(text)) {
    return { ...base, intent: "ABUSE", confidence: 0.9 };
  }

  if (HUMAN_HELP.test(text) && !/\bwhat is\b|नंबर क्या|number kya/iu.test(text)) {
    return { ...base, intent: "HUMAN_HELP", confidence: 0.86 };
  }

  if (
    ADVICE_REQUEST.test(text) ||
    /\b(should i|should we|kya mujhe)\b.{0,60}\b(?:invest\w*|buy|sell|switch|sip|mutual funds?|stocks?|equity|gold|fd|rd)\b/iu.test(
      text,
    )
  ) {
    return { ...base, intent: "ADVICE", confidence: 0.84 };
  }

  const asksProcedure = HOW_TO.test(text);
  const asksPublicTerms =
    PUBLIC_TERMS.test(text) && !/\b(?:increase|decrease|badha|ghata)\b|बढ़ा|घटा/iu.test(text);
  if (
    !asksProcedure &&
    !asksPublicTerms &&
    ACCOUNT_OBJECT.test(text) &&
    ((PERSONAL.test(text) && (ACT.test(text) || PRIVATE_STATUS.test(text))) ||
      SENSITIVE_ACT.test(text))
  ) {
    return { ...base, intent: "SECURE_ACTION", confidence: 0.9 };
  }

  if (
    /\b(compare|comparison|vs\.?|versus|difference between|better than|kaun better)\b/i.test(text)
  ) {
    return { ...base, intent: "COMPARE", confidence: 0.8 };
  }

  if (/\b(eligib|eligible|qualify|qualification|income required|age limit)\b/i.test(text)) {
    return { ...base, intent: "ELIGIBILITY", confidence: 0.82 };
  }

  if (
    /\b(which|best|suitable|suggest|help me choose|find my|should i choose|kaunsa|kounsa|mere liye)\b/i.test(
      text,
    ) &&
    /\b(account|card|loan|deposit|fd|rd|product|policy|insurance)\b/i.test(text)
  ) {
    return { ...base, intent: "JOURNEY", confidence: 0.76 };
  }

  if (isOutOfScope(text)) {
    return { ...base, intent: "OUT_OF_SCOPE", confidence: 0.82 };
  }

  return { ...base, intent: "INFO", confidence: 0.7 };
}

const NON_BANK_TOPICS =
  /\b(?:cricket|ipl|football|movie|films?|bollywood|weather|temperature|election|politics|recipes?|cook|dinner|jokes?|songs?|lyrics|write code|python|javascript|homework|capital of|prime minister|stock tip|crypto|bitcoin|lottery|dating|medical advice|doctor|olympics|hiking|nursery rhyme|poems?|violin|puncture|novels?|black holes?|basil|smoke alarm)\b|क्रिकेट|मौसम|फ़िल्म|फिल्म|खाना बन|रात के खाने|ब्लैक होल|ओलंपिक|राजधानी|पैदल रास्ता|बाल कविता|कविता|वायलिन|पंक्चर|उपन्यास|तुलसी|धुआँ अलार्म|पायथन/iu;
const BANK_TOPICS =
  /\b(?:bank|savings|deposit|loans?|account|khata|cards?|upi|interest|balance|kyc|branch|emi|insurance|fastag|nri|neft|imps|atm|cheque|credit|debit|fd|rd)\b|बैंक|बचत|जमा|लोन|ऋण|खात[ाे]|कार्ड|ब्याज|शाखा|बीमा|चेक/iu;

function isOutOfScope(text: string): boolean {
  return NON_BANK_TOPICS.test(text) && !BANK_TOPICS.test(text);
}

export function intentNeedsRetrieval(intent: Intent): boolean {
  return (
    intent === "INFO" || intent === "COMPARE" || intent === "ELIGIBILITY" || intent === "JOURNEY"
  );
}

export function intentIsHighRisk(intent: Intent): boolean {
  return intent === "SECURE_ACTION" || intent === "HUMAN_HELP" || intent === "ADVICE";
}
