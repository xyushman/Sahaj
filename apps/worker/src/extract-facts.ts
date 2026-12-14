export interface ExtractedFact {
  product: string;
  attribute: string;
  value: string;
  numeric: number;
  unit: "INR" | "%" | "years";
  qualifier: string | null;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  evidence: string;
}

const PRODUCTS: Array<[string, RegExp]> = [
  ["digital_savings", /\bdigital savings\b/iu],
  ["salary_account", /\bsalary accounts?\b/iu],
  ["savings_account", /\bsavings accounts?\b/iu],
  ["fixed_deposit", /\b(fixed deposits?|term deposits?)\b/iu],
  ["recurring_deposit", /\brecurring deposits?\b/iu],
  ["current_account", /\bcurrent accounts?\b/iu],
  ["altura_credit_card", /\baltura\b/iu],
  ["zenith_credit_card", /\bzenith\b/iu],
  ["credit_card", /\bcredit cards?\b/iu],
  ["debit_card", /\bdebit cards?\b/iu],
  ["home_loan", /\b(home|housing) loans?\b/iu],
  ["personal_loan", /\bpersonal loans?\b/iu],
  ["gold_loan", /\bgold loans?\b/iu],
  ["fastag", /\bfastag\b/iu],
  ["upi", /\bupi\b/iu],
];

const LABELS: Record<string, { attribute: string; unit: ExtractedFact["unit"] }> = {
  "minimum average monthly balance": { attribute: "min_balance", unit: "INR" },
  "average monthly balance requirement": { attribute: "min_balance", unit: "INR" },
  "average monthly balance": { attribute: "min_balance", unit: "INR" },
  "minimum balance": { attribute: "min_balance", unit: "INR" },
  "interest rate": { attribute: "interest_rate", unit: "%" },
  "rate of interest": { attribute: "interest_rate", unit: "%" },
  "annual fee": { attribute: "annual_fee", unit: "INR" },
  "joining fee": { attribute: "joining_fee", unit: "INR" },
  "processing fee": { attribute: "processing_fee", unit: "INR" },
  "replacement fee": { attribute: "replacement_fee", unit: "INR" },
  "closure fee": { attribute: "closure_fee", unit: "INR" },
  "daily atm withdrawal limit": { attribute: "atm_daily_limit", unit: "INR" },
  "daily payment limit": { attribute: "payment_daily_limit", unit: "INR" },
  "daily transaction limit": { attribute: "transaction_daily_limit", unit: "INR" },
  "minimum monthly income": { attribute: "eligibility_min_income", unit: "INR" },
  "minimum age": { attribute: "eligibility_min_age", unit: "years" },
};
const assertion = new RegExp(
  `\\b(${Object.keys(LABELS).join("|")})\\s*(?::\\s*|(?:is|of|starts at|is up to)\\s+)((?:₹|INR\\s+|Rs\\.?\\s*)?\\s*([0-9][0-9,]*(?:\\.[0-9]+)?)(?:\\s*(%|years?))?(?:\\s*(?:p\\.a\\.|per annum))?)(?=$|[\\s,.;)])`,
  "iu",
);
const firstDate = /\beffective (?:from|on) (\d{4}-\d{2}-\d{2})\b/iu;
const lastDate = /\b(?:valid|effective) (?:until|through|to) (\d{4}-\d{2}-\d{2})\b/iu;

function normalizedDate(value?: string): string | null {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value
    ? value
    : null;
}

function productOf(title: string, heading: string, evidence: string): string | undefined {
  for (const context of [evidence, heading, title]) {
    const matches = PRODUCTS.filter(([, pattern]) => pattern.test(context));
    // More specific terms also match their parent product. Prefer the explicit variant.
    const products = matches
      .map(([product]) => product)
      .filter(
        (product, _, all) =>
          !(
            product === "savings_account" &&
            all.some((item) => ["digital_savings", "salary_account"].includes(item))
          ) && !(product === "credit_card" && all.some((item) => item.endsWith("_credit_card"))),
      );
    if (products.length === 1) return products[0];
    if (products.length > 1) return undefined;
  }
  return undefined;
}

export function extractFacts(title: string, heading: string, text: string): ExtractedFact[] {
  const explicitFrom = text.match(firstDate)?.[1];
  const explicitTo = text.match(lastDate)?.[1];
  const effectiveFrom = normalizedDate(explicitFrom);
  const effectiveTo = normalizedDate(explicitTo);
  if (
    (explicitFrom && !effectiveFrom) ||
    (explicitTo && !effectiveTo) ||
    (effectiveFrom && effectiveTo && effectiveFrom > effectiveTo)
  )
    return [];

  return text.split(/(?<=[.!?;])\s+(?=\p{L})/u).flatMap((sentence) => {
    const evidence = sentence.trim();
    const match = assertion.exec(evidence);
    if (!match || evidence.length > 400) return [];
    const product = productOf(title, heading, evidence);
    const label = LABELS[match[1]!.toLowerCase()];
    if (!product || !label) return [];
    const value = match[2]!.trim();
    if (label.unit === "INR" && !/^(?:₹|INR|Rs\.?)/iu.test(value)) return [];
    if (label.unit === "%" && match[4] !== "%") return [];
    if (label.unit === "years" && !/^years?$/iu.test(match[4] ?? "")) return [];
    const numeric = Number(match[3]!.replaceAll(",", ""));
    if (!Number.isFinite(numeric) || numeric < 0) return [];

    const rest = evidence.slice((match.index ?? 0) + match[0].length);
    const scope = /^\s*(for|on|in)\s+([^.;]{1,80})/iu.exec(rest)?.[2]?.trim();
    // A single value is reviewable. Ranges and tier tables need a human transcription.
    if (
      /^\s*(?:[-–—]|to\b|or\b)\s*\d/iu.test(rest) ||
      (/\d/u.test(rest) && !scope && !firstDate.test(rest) && !lastDate.test(rest))
    )
      return [];
    const bound = /\bstarts at\b/iu.test(match[0])
      ? "from"
      : /\bup to\b/iu.test(match[0])
        ? "up to"
        : null;
    const qualifier =
      [bound, scope?.replace(/\s+effective\b.*$/iu, "").toLowerCase()]
        .filter(Boolean)
        .join(" / ") || null;
    return [
      {
        product,
        attribute: label.attribute,
        value,
        numeric,
        unit: label.unit,
        qualifier,
        effectiveFrom,
        effectiveTo,
        evidence,
      },
    ];
  });
}
