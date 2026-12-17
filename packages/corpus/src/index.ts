import type { Citation, Lang, PageType } from "@sahaj/types";

/**
 * Curated AU Bank public-content snapshot used by the prototype.
 *
 * Every fact is stored separately from the prose so the verifier can check
 * numbers against a typed registry instead of trusting a language model. The
 * snapshot is illustrative: the admin console and the UI both label it as a
 * demo snapshot and link to the official page for the live value.
 */

export const CORPUS_VERSION = "2026.12.10-demo.1";
export const CORPUS_AS_OF = "2026-12-10T02:14:00.000Z";
export const CORPUS_AS_OF_LABEL = "10 Dec 2026";
export const CORPUS_DISCLAIMER =
  "Demo snapshot of public AU Bank pages. Values are illustrative and must be verified on the official page before use.";

export interface CorpusChunk {
  id: string;
  pageId: string;
  heading: string;
  anchor: string;
  text: string;
  /** Extra retrieval terms that do not appear verbatim in the prose. */
  keywords: string[];
}

export interface CorpusPage {
  id: string;
  title: string;
  url: string;
  pageType: PageType;
  section: string;
  lastVerified: string;
  summary: string;
  summaryHi?: string;
  summaryHinglish?: string;
  keywords: string[];
  chunks: CorpusChunk[];
}

export interface CorpusFact {
  id: string;
  pageId: string;
  chunkId: string;
  product: string;
  attribute: string;
  value: string;
  valueNum?: number;
  unit?: string;
  qualifier?: string;
  effectiveFrom?: string;
}

const VERIFIED = CORPUS_AS_OF;

function chunk(
  id: string,
  pageId: string,
  heading: string,
  anchor: string,
  text: string,
  keywords: string[] = [],
): CorpusChunk {
  return { id, pageId, heading, anchor, text, keywords };
}

export const CORPUS_PAGES: CorpusPage[] = [
  {
    id: "savings-overview",
    title: "Savings Accounts — Features, Balance and Interest",
    url: "https://www.au.bank.in/personal-banking/savings-account",
    pageType: "html",
    section: "Accounts",
    lastVerified: VERIFIED,
    summary:
      "AU Bank offers a standard savings account, a digital savings account opened with video KYC, and a salary account. Eligibility, minimum balance and interest tiers differ by variant.",
    summaryHi:
      "AU बैंक स्टैंडर्ड बचत खाता, वीडियो KYC से खुलने वाला डिजिटल बचत खाता और वेतन खाता देता है। पात्रता, न्यूनतम बैलेंस और ब्याज दरें हर वैरिएंट में अलग हैं।",
    summaryHinglish:
      "AU Bank standard savings account, video KYC se khulne wala digital savings account aur salary account deta hai. Eligibility, minimum balance aur interest har variant mein alag hai.",
    keywords: ["savings", "account", "bachat", "khata", "interest", "balance", "eligibility"],
    chunks: [
      chunk(
        "savings.features",
        "savings-overview",
        "Account variants",
        "variants",
        "AU Bank savings accounts are offered as a standard savings account, a digital savings account opened through video KYC, and a salary account for employees of participating organisations. All variants require KYC verification and are available to resident individuals. Joint accounts are allowed; a minor can operate an account through a guardian.",
        ["variant", "standard", "digital", "salary", "joint", "minor", "video kyc"],
      ),
      chunk(
        "savings.balance",
        "savings-overview",
        "Average monthly balance",
        "minimum-balance",
        "The standard AU Savings Account requires an average monthly balance of ₹2,500 in metro branches and ₹1,000 in semi-urban and rural branches. The digital savings account is offered with a zero-balance requirement, subject to the terms shown at account opening. Charges may apply if the average monthly balance falls below the prescribed amount.",
        ["minimum balance", "amb", "metro", "semi urban", "rural", "zero balance", "charges"],
      ),
      chunk(
        "savings.interest",
        "savings-overview",
        "Savings interest",
        "interest-rate",
        "Interest on savings balances is calculated daily and credited quarterly. Illustrative published tiers are 3.50% per annum up to ₹1 lakh, 6.00% per annum above ₹1 lakh up to ₹10 lakh, and 7.00% per annum above ₹10 lakh. Savings rates are floating and subject to change; the applicable rate is shown on the official page.",
        ["interest rate", "savings rate", "quarterly", "tier", "byaj", "daily"],
      ),
      chunk(
        "savings.eligibility",
        "savings-overview",
        "Who can open an account",
        "eligibility",
        "Resident individuals aged 18 or above can open a savings account. A PAN and an accepted address proof are mandatory for residents. Senior citizens can open the same account and are eligible for the published senior-citizen deposit concessions where applicable. Non-resident customers need an NRE or NRO account instead.",
        ["eligibility", "age", "18", "pan", "senior citizen", "nri", "nre", "nro"],
      ),
    ],
  },
  {
    id: "savings-digital",
    title: "Digital Savings Account — Video KYC",
    url: "https://www.au.bank.in/personal-banking/savings-account/digital-savings-account",
    pageType: "html",
    section: "Accounts",
    lastVerified: VERIFIED,
    summary:
      "The digital savings account is opened through video KYC, has no minimum balance requirement in the demo snapshot, and includes a virtual debit card while the physical card is dispatched.",
    summaryHi: "डिजिटल बचत खाता वीडियो KYC से खुलता है और इस डेमो स्नैपशॉट में न्यूनतम बैलेंस की आवश्यकता नहीं है।",
    summaryHinglish:
      "Digital savings account video KYC se khulta hai aur is demo snapshot mein minimum balance ki zaroorat nahi hai.",
    keywords: ["digital", "video kyc", "instant", "zero balance", "virtual debit card"],
    chunks: [
      chunk(
        "digital.process",
        "savings-digital",
        "Opening a digital account",
        "open",
        "The digital savings account can be opened from the AU Bank mobile app in three steps: verify your mobile number with an OTP, complete video KYC with a PAN and Aadhaar, and sign the account-opening form digitally. A virtual debit card is issued immediately and a physical card is dispatched after activation.",
        ["open digital account", "video kyc", "otp", "pan", "aadhaar", "activation", "app"],
      ),
      chunk(
        "digital.balance",
        "savings-digital",
        "Balance requirement and limits",
        "limits",
        "The digital savings account has no average monthly balance requirement in this demo snapshot. Transaction limits still apply: ₹1 lakh per day for UPI and ₹25,000 per day for ATM withdrawals on the issued card. Limits can be changed from the app under card controls.",
        ["zero balance", "upi limit", "atm limit", "1 lakh", "25000", "card controls"],
      ),
      chunk(
        "digital.upgrade",
        "savings-digital",
        "Upgrading to a full-service account",
        "upgrade",
        "A digital savings customer can visit a branch to convert the account into a full-service savings account. The conversion keeps the same account number and requires fresh proof of address only if the address has changed. A physical welcome kit is issued after conversion.",
        ["upgrade", "branch", "full service", "convert", "account number"],
      ),
    ],
  },
  {
    id: "salary",
    title: "Salary Account — Zero Balance with Salary Credit",
    url: "https://www.au.bank.in/personal-banking/savings-account/salary-account",
    pageType: "html",
    section: "Accounts",
    lastVerified: VERIFIED,
    summary:
      "The AU salary account is a zero-balance account for employees of participating organisations, with salary credits required each month and optional overdraft eligibility after a review.",
    summaryHi:
      "AU का सैलरी खाता भाग लेने वाली कंपनियों के कर्मचारियों के लिए जीरो-बैलेंस खाता है। हर महीने सैलरी क्रेडिट होनी चाहिए; समीक्षा के बाद ओवरड्राफ्ट की सुविधा मिल सकती है।",
    summaryHinglish:
      "AU salary account participating companies ke employees ke liye zero-balance account hai. Har mahine salary credit honi chahiye; review ke baad overdraft mil sakta hai.",
    keywords: ["salary", "corporate", "zero balance", "employer", "payroll"],
    chunks: [
      chunk(
        "salary.eligibility",
        "salary",
        "Eligibility",
        "eligibility",
        "The salary account is available to employees of organisations that have a salary-account arrangement with AU Bank. The account carries no minimum balance requirement while salary is credited each month. If salary credits stop for three consecutive months, the bank may convert it to a standard savings account after notice.",
        ["salary account", "employer", "payroll", "zero balance", "three months"],
      ),
      chunk(
        "salary.benefits",
        "salary",
        "Benefits",
        "benefits",
        "Salary-account customers receive a free debit card, free NEFT and IMPS transfers through digital channels, and preferential pricing on personal loans and home loans subject to credit assessment. An overdraft may be offered after six salary credits, subject to eligibility and bank approval.",
        ["salary benefits", "free neft", "overdraft", "personal loan", "home loan", "six"],
      ),
    ],
  },
  {
    id: "documents",
    title: "Documents Required to Open an Account",
    url: "https://www.au.bank.in/officially-valid-documents-for-kyc",
    pageType: "html",
    section: "Accounts",
    lastVerified: VERIFIED,
    summary:
      "Resident individuals need PAN, an accepted address proof, a photograph and signature. Aadhaar can be used for e-KYC. NRI and minor-account documents differ.",
    summaryHi:
      "निवासी व्यक्तियों को PAN, स्वीकृत पते का प्रमाण, फोटो और हस्ताक्षर चाहिए। आधार e-KYC के लिए मान्य है। NRI और माइनर खातों के दस्तावेज़ अलग हैं।",
    summaryHinglish:
      "Resident individuals ko PAN, accepted address proof, photo aur signature chahiye. Aadhaar e-KYC ke liye valid hai. NRI aur minor account ke documents alag hain.",
    keywords: ["documents", "kyc", "pan", "aadhaar", "address proof", "dastavez"],
    chunks: [
      chunk(
        "documents.resident",
        "documents",
        "Resident individual checklist",
        "resident",
        "For a resident individual savings account, carry a PAN card, an accepted address proof such as a passport, driving licence, electricity bill or rent agreement, one recent passport-size photograph, and your signature on the account-opening form. Aadhaar is accepted for e-KYC where the customer consents.",
        [
          "documents required",
          "pan card",
          "aadhaar",
          "address proof",
          "passport",
          "driving licence",
          "photo",
          "rent agreement",
        ],
      ),
      chunk(
        "documents.proofs",
        "documents",
        "Acceptable address proofs",
        "address-proof",
        "Accepted address proofs include a passport, driving licence, voter ID, electricity or water bill not older than three months, rent agreement with a utility bill, and an employer-issued address letter. A mobile bill is accepted only when it shows the full address. Expired documents are not accepted.",
        ["address proof", "voter id", "utility bill", "three months", "employer letter"],
      ),
      chunk(
        "documents.nri",
        "documents",
        "NRI and minor accounts",
        "nri-minor",
        "For an NRE or NRO account, an NRI needs a valid passport, visa or residence proof, overseas address proof, PAN or Form 60, and an Indian address proof. A minor account requires the minor's birth certificate, the guardian's KYC, and a guardianship declaration. The guardian must sign the account mandate.",
        ["nri documents", "minor account", "birth certificate", "guardian", "nre", "nro"],
      ),
    ],
  },
  {
    id: "fees",
    title: "Schedule of Charges",
    url: "https://www.au.bank.in/service-fee",
    pageType: "html",
    section: "Pricing",
    lastVerified: VERIFIED,
    summary:
      "The demo schedule lists charges for balance shortfall, cash handling, card replacement, duplicate statements and digital transfers. The latest official schedule is on the Service Fees and Charges page.",
    summaryHi:
      "इस डेमो शुल्क सूची में न्यूनतम बैलेंस की कमी, नकद जमा, कार्ड बदलने, डुप्लिकेट स्टेटमेंट और डिजिटल ट्रांसफर के शुल्क दिए गए हैं। नवीनतम आधिकारिक सूची Service Fees and Charges पृष्ठ पर है।",
    summaryHinglish:
      "Is demo schedule mein minimum balance shortfall, cash deposit, card replacement, duplicate statement aur digital transfer ke charges diye gaye hain. Latest official schedule Service Fees and Charges page par hai.",
    keywords: ["charges", "fees", "shulk", "pricing", "penalty", "statement"],
    chunks: [
      chunk(
        "fees.balance",
        "fees",
        "Balance shortfall and cash handling",
        "balance-charges",
        "A shortfall in the average monthly balance attracts a charge of ₹100 per month for the standard savings account. The first three cash deposits at a branch in a month are free; beyond that, ₹100 applies per ₹1 lakh deposited, subject to a minimum of ₹100. Digital transfers through NEFT and IMPS are free.",
        ["minimum balance penalty", "100", "cash deposit", "free transactions", "neft", "imps"],
      ),
      chunk(
        "fees.cards",
        "fees",
        "Cards and statements",
        "card-charges",
        "Debit-card replacement costs ₹200. The annual fee for the standard debit card is ₹150; the digital-account virtual card has no annual fee. A duplicate account statement costs ₹100 per request. Cheque books are issued free for the first book, and later books are charged at ₹2 per leaf.",
        ["debit card fee", "replacement", "200", "150", "duplicate statement", "cheque book"],
      ),
      chunk(
        "fees.closure",
        "fees",
        "Account closure",
        "closure",
        "Savings-account closure is free after 12 months. Closing an account within 12 months attracts a fee of ₹500. Any unpaid charges and the balance in the account are settled at closure. Closing an account does not remove the customer's credit-report history.",
        ["account closure", "500", "12 months", "free closure"],
      ),
    ],
  },
  {
    id: "fd",
    title: "Fixed Deposit — Tenure and Interest Rates",
    url: "https://www.au.bank.in/personal-banking/term-deposits/fixed-deposits",
    pageType: "html",
    section: "Deposits",
    lastVerified: VERIFIED,
    summary:
      "Fixed deposits start at ₹1,000 for 7 days to 10 years. The demo rate card ranges from 3.50% to 7.50%, with a 0.50% senior-citizen addition. Premature withdrawal, loans against FD and DICGC cover are covered on the page.",
    summaryHi:
      "फिक्स्ड डिपॉज़िट ₹1,000 से शुरू होकर 7 दिन से 10 वर्ष तक होती है। डेमो रेट कार्ड 3.50% से 7.50% है और वरिष्ठ नागरिकों को 0.50% अतिरिक्त मिलता है।",
    summaryHinglish:
      "Fixed deposit ₹1,000 se shuru hoti hai, 7 din se 10 saal tak. Demo rate card 3.50% se 7.50% hai aur senior citizens ko 0.50% extra milta hai.",
    keywords: ["fd", "fixed deposit", "term deposit", "tenure", "senior citizen", "premature"],
    chunks: [
      chunk(
        "fd.tenure",
        "fd",
        "Tenure and minimum amount",
        "tenure",
        "A fixed deposit can be opened for a minimum of ₹1,000 and a maximum of ₹2 crore. Tenures run from 7 days to 10 years. Interest is compounded quarterly and can be paid monthly or at maturity. A nomination is mandatory at opening for a single-holder deposit.",
        ["minimum fd", "1000", "tenure", "7 days", "10 years", "compounding", "nomination"],
      ),
      chunk(
        "fd.rates",
        "fd",
        "Rate card",
        "interest-rates",
        "Illustrative fixed-deposit rates are 3.50% per annum for 7 to 29 days, 5.50% for 1 to 6 months, 7.00% for 6 months to 1 year, 7.25% for 1 to 2 years, 7.50% for 2 to 3 years, and 7.25% for 3 to 5 years. Senior citizens receive an additional 0.50% per annum. Rates are subject to change.",
        ["fd rates", "7.25", "7.50", "8.00", "senior citizen", "1 year", "2 years", "3 years"],
      ),
      chunk(
        "fd.withdrawal",
        "fd",
        "Premature withdrawal and loan against FD",
        "premature-withdrawal",
        "Premature withdrawal is allowed. If the deposit is closed before maturity, a penalty of 0.50% is applied to the applicable rate for the completed tenure. A loan against a fixed deposit is available up to 90% of the deposit value, subject to bank policy; the deposit continues to earn interest.",
        ["premature withdrawal", "penalty", "0.50", "loan against fd", "90 percent"],
      ),
      chunk(
        "fd.insurance",
        "fd",
        "Deposit insurance",
        "insurance",
        "Deposits are insured by the Deposit Insurance and Credit Guarantee Corporation up to ₹5 lakh per depositor per bank. This cover includes savings and fixed deposits held in the same right and capacity. The insurance limit applies per bank, not per branch or per account.",
        ["dicgc", "5 lakh", "insurance", "deposit cover"],
      ),
    ],
  },
  {
    id: "rd",
    title: "Recurring Deposit — Monthly Savings",
    url: "https://www.au.bank.in/personal-banking/term-deposits/recurring-deposits",
    pageType: "html",
    section: "Deposits",
    lastVerified: VERIFIED,
    summary:
      "Recurring deposits need a monthly instalment from ₹500 for 6 to 120 months. The demo rate is 7.00% per annum, with the same premature-withdrawal discipline as a fixed deposit.",
    summaryHi:
      "रेकरिंग डिपॉज़िट में ₹500 से शुरू होकर 6 से 120 महीनों तक हर महीने किस्त जमा करनी होती है। डेमो दर 7.00% प्रति वर्ष है और समय से पहले बंद करने पर फिक्स्ड डिपॉज़िट जैसे नियम लागू होते हैं।",
    summaryHinglish:
      "Recurring deposit mein ₹500 se shuru karke 6 se 120 mahine tak har mahine instalment deni hoti hai. Demo rate 7.00% per annum hai; premature closure par FD jaisa penalty lagta hai.",
    keywords: ["rd", "recurring deposit", "monthly", "instalment", "500"],
    chunks: [
      chunk(
        "rd.features",
        "rd",
        "How a recurring deposit works",
        "features",
        "A recurring deposit requires a fixed monthly instalment of at least ₹500 for a tenure of 6 to 120 months. Interest is compounded quarterly at the published rate, currently 7.00% per annum in this demo snapshot. The maturity amount is paid to the registered account or renewed on instruction.",
        ["rd rate", "500", "7.00", "monthly deposit", "maturity"],
      ),
      chunk(
        "rd.missed",
        "rd",
        "Missed instalments and premature closure",
        "missed-instalment",
        "A missed instalment attracts a charge of ₹50 and must be paid with the next instalment. Premature closure is allowed after three instalments, with a 0.50% penalty on the applicable rate. A recurring deposit can be used as security for a loan up to 90% of the deposited value.",
        ["missed instalment", "50", "premature", "penalty", "loan"],
      ),
    ],
  },
  {
    id: "current",
    title: "Current Account for Businesses",
    url: "https://www.au.bank.in/personal-banking/current-account",
    pageType: "html",
    section: "Business",
    lastVerified: VERIFIED,
    summary:
      "Current accounts are for proprietors, partnerships, companies and trusts. The demo monthly average balance is ₹10,000 for a small business and ₹25,000 for a corporate account, with cash-handling and cheque facilities.",
    summaryHi:
      "करेंट खाते प्रोप्राइटर, पार्टनरशिप, कंपनी और ट्रस्ट के लिए हैं। डेमो में छोटे व्यवसाय के लिए ₹10,000 और कॉर्पोरेट खाते के लिए ₹25,000 औसत मासिक बैलेंस है; कैश और चेक सुविधाएँ उपलब्ध हैं।",
    summaryHinglish:
      "Current account proprietors, partnerships, companies aur trusts ke liye hai. Demo mein small business ke liye ₹10,000 aur corporate account ke liye ₹25,000 average monthly balance hai.",
    keywords: ["current account", "business", "proprietor", "company", "gst", "msme"],
    chunks: [
      chunk(
        "current.eligibility",
        "current",
        "Eligibility and documents",
        "eligibility",
        "Current accounts are available to sole proprietors, partnerships, private limited companies, public limited companies and trusts. Documents include the constitution certificate or partnership deed, PAN of the entity, GST registration where applicable, address proof, and KYC of authorised signatories.",
        ["business documents", "partnership deed", "gst", "incorporation", "signatory"],
      ),
      chunk(
        "current.balance",
        "current",
        "Monthly average balance",
        "balance",
        "The current account requires a monthly average balance of ₹10,000 for the small-business variant and ₹25,000 for the corporate variant. Cash deposits at a branch are free for the first five transactions each month; additional cash handling is charged at ₹100 per ₹1 lakh deposited.",
        ["current account balance", "10000", "25000", "cash handling"],
      ),
    ],
  },
  {
    id: "debit-card",
    title: "Debit Cards — Limits and Controls",
    url: "https://www.au.bank.in/personal-banking/debit-cards",
    pageType: "html",
    section: "Cards",
    lastVerified: VERIFIED,
    summary:
      "AU debit cards are contactless and support domestic and international use. The demo daily limits are ₹25,000 at ATMs and ₹1,00,000 for purchases; customers can lock or change limits in the app.",
    summaryHi:
      "AU डेबिट कार्ड कॉन्टैक्टलेस हैं और देश-विदेश में काम करते हैं। डेमो में ATM से ₹25,000 और खरीदारी के लिए ₹1,00,000 की दैनिक सीमा है। ऐप में कार्ड लॉक या ब्लॉक किया जा सकता है और सीमा बदली जा सकती है।",
    summaryHinglish:
      "AU debit card contactless hain aur domestic/international use ke liye chalte hain. Demo daily limit ATM par ₹25,000 aur purchases par ₹1,00,000 hai. App mein card lock ya block kar sakte hain aur limit change kar sakte hain.",
    keywords: ["debit card", "atm", "pos", "contactless", "limits", "block card"],
    chunks: [
      chunk(
        "debit.limits",
        "debit-card",
        "Daily limits",
        "limits",
        "The standard AU debit card has a daily ATM withdrawal limit of ₹25,000 and a daily point-of-sale and online purchase limit of ₹1,00,000. International usage is disabled by default and can be enabled for a trip in the app. Contactless payments are enabled up to ₹5,000 per tap without a PIN.",
        ["atm limit", "25000", "purchase limit", "1 lakh", "contactless", "5000", "international"],
      ),
      chunk(
        "debit.controls",
        "debit-card",
        "Card controls and blocking",
        "controls",
        "Customers can lock a debit card instantly in the AU Bank app or by calling customer care. A locked card can be unlocked by the customer; a lost card should be blocked permanently and replaced. Replacement costs ₹200, and a virtual card is issued immediately while the physical card is produced.",
        ["block debit card", "lock card", "lost card", "replace card", "200", "virtual card"],
      ),
      chunk(
        "debit.fees",
        "debit-card",
        "Fees",
        "fees",
        "The standard debit card has an annual fee of ₹150 and a replacement fee of ₹200. The virtual card bundled with the digital savings account has no annual fee. There is no charge for using an AU ATM; other-bank ATM withdrawals beyond five free transactions a month cost ₹21 each.",
        ["debit card annual fee", "150", "replacement 200", "other bank atm", "21"],
      ),
    ],
  },
  {
    id: "credit-card",
    title: "Credit Cards — Eligibility and Fees",
    url: "https://www.au.bank.in/personal-banking/credit-cards",
    pageType: "html",
    section: "Cards",
    lastVerified: VERIFIED,
    summary:
      "The Altura and Zenith credit cards are offered to salaried and self-employed applicants. The demo eligibility is a monthly income of ₹25,000 for Altura and ₹75,000 for Zenith. Fees, rewards and billing are explained on the official page.",
    summaryHi:
      "Altura और Zenith क्रेडिट कार्ड वेतनभोगी और स्व-नियोजित आवेदकों के लिए हैं। डेमो पात्रता Altura के लिए ₹25,000 और Zenith के लिए ₹75,000 मासिक आय है। शुल्क, रिवॉर्ड और बिलिंग आधिकारिक पेज पर दिए गए हैं।",
    summaryHinglish:
      "Altura aur Zenith credit cards salaried aur self-employed applicants ke liye hain. Demo eligibility Altura ke liye ₹25,000 aur Zenith ke liye ₹75,000 monthly income hai.",
    keywords: ["credit card", "altura", "zenith", "rewards", "eligibility", "annual fee"],
    chunks: [
      chunk(
        "credit.eligibility",
        "credit-card",
        "Eligibility",
        "eligibility",
        "The Altura credit card is available to salaried applicants aged 21 to 60 with a monthly income of at least ₹25,000. The Zenith card requires a monthly income of ₹75,000. Self-employed applicants need two years of business vintage and income proof. Final approval depends on the bank's credit assessment.",
        ["credit card eligibility", "25000", "75000", "income", "salaried", "age 21", "60"],
      ),
      chunk(
        "credit.fees",
        "credit-card",
        "Fees and rewards",
        "fees",
        "The Altura card has no joining fee and an annual fee of ₹499, waived on spending ₹1 lakh in a year. The Zenith card has a joining fee of ₹2,999 and an annual fee of ₹2,999. Both cards earn reward points on eligible spends; fuel, cash advances and wallet loads are excluded.",
        ["annual fee", "499", "2999", "joining fee", "reward points", "fuel"],
      ),
      chunk(
        "credit.security",
        "credit-card",
        "Billing and security",
        "security",
        "Credit-card bills are generated monthly and are payable by the due date. Customers can set transaction limits, block the card and enable international usage in the app. The bank never asks for the card number, CVV, PIN or OTP over a call, email or chat.",
        ["credit card bill", "due date", "cvv", "otp", "international usage"],
      ),
    ],
  },
  {
    id: "loans-home",
    title: "Home Loans — Eligibility and Documents",
    url: "https://www.au.bank.in/personal-banking/home-loan",
    pageType: "html",
    section: "Loans",
    lastVerified: VERIFIED,
    summary:
      "Home loans start at 8.50% per annum in the demo snapshot, up to 90% funding and 30-year tenure. Salaried applicants need a monthly income of ₹25,000; self-employed applicants need two years of ITR.",
    summaryHi:
      "होम लोन डेमो स्नैपशॉट में 8.50% प्रति वर्ष से शुरू होते हैं, संपत्ति मूल्य का 90% तक और 30 साल तक की अवधि के लिए। वेतनभोगी के लिए ₹25,000 मासिक आय और स्व-नियोजित के लिए दो साल का ITR चाहिए।",
    summaryHinglish:
      "Home loan demo snapshot mein 8.50% per annum se shuru hota hai, property value ke 90% tak aur 30 saal tak. Salaried ke liye ₹25,000 monthly income aur self-employed ke liye 2 saal ka ITR chahiye.",
    keywords: [
      "home loan",
      "housing loan",
      "interest",
      "eligibility",
      "documents",
      "processing fee",
    ],
    chunks: [
      chunk(
        "home.eligibility",
        "loans-home",
        "Eligibility",
        "eligibility",
        "A home loan is available to salaried and self-employed applicants aged 21 to 65. Salaried applicants need a monthly income of at least ₹25,000; self-employed applicants need two years of filed income-tax returns. The loan can fund up to 90% of the property value and run for up to 30 years.",
        ["home loan eligibility", "25000", "90 percent", "30 years", "self employed", "itr"],
      ),
      chunk(
        "home.rates",
        "loans-home",
        "Rate and charges",
        "rates",
        "Illustrative home-loan rates start at 8.50% per annum for eligible salaried applicants and 8.75% for self-employed applicants. A processing fee of 0.50% of the loan amount applies, subject to a minimum of ₹5,000. The final rate depends on credit assessment and the property.",
        ["home loan rate", "8.50", "8.75", "processing fee", "0.50", "5000"],
      ),
      chunk(
        "home.documents",
        "loans-home",
        "Documents",
        "documents",
        "Salaried applicants submit three months of salary slips, six months of bank statements, Form 16 and KYC documents. Self-employed applicants submit two years of ITR, profit-and-loss and balance-sheet statements, business proof and six months of bank statements. Property documents are required after sanction.",
        ["home loan documents", "salary slips", "form 16", "itr", "property papers"],
      ),
    ],
  },
  {
    id: "loans-personal",
    title: "Personal Loans — Amount, Tenure and Cost",
    url: "https://www.au.bank.in/personal-banking/personal-loan",
    pageType: "html",
    section: "Loans",
    lastVerified: VERIFIED,
    summary:
      "Personal loans go up to ₹50 lakh for 12 to 84 months. The demo rate starts at 10.25% per annum. Eligibility is a monthly income of ₹20,000 for salaried applicants and ₹25,000 for self-employed applicants.",
    summaryHi:
      "पर्सनल लोन ₹50,000 से ₹50 लाख तक, 12 से 84 महीनों के लिए। डेमो दर 10.25% प्रति वर्ष से है। वेतनभोगी के लिए ₹20,000 और स्व-नियोजित के लिए ₹25,000 मासिक आय चाहिए।",
    summaryHinglish:
      "Personal loan ₹50,000 se ₹50 lakh tak, 12 se 84 months ke liye milta hai. Demo rate 10.25% per annum se hai. Salaried ke liye ₹20,000 aur self-employed ke liye ₹25,000 monthly income chahiye.",
    keywords: ["personal loan", "emi", "tenure", "eligibility", "interest rate"],
    chunks: [
      chunk(
        "personal.features",
        "loans-personal",
        "Amount and tenure",
        "features",
        "A personal loan is available from ₹50,000 up to ₹50 lakh for a tenure of 12 to 84 months. The illustrative interest rate starts at 10.25% per annum. There is no collateral requirement. The EMI is fixed for the chosen tenure, and part-prepayment is allowed after six EMIs.",
        ["personal loan amount", "50 lakh", "84 months", "10.25", "emi", "prepayment"],
      ),
      chunk(
        "personal.eligibility",
        "loans-personal",
        "Eligibility and fees",
        "eligibility",
        "Salaried applicants need a monthly income of at least ₹20,000 and 12 months of work experience; self-employed applicants need ₹25,000 monthly income and two years of business vintage. A processing fee of up to 2.00% of the loan amount applies. Approval depends on credit assessment.",
        ["personal loan eligibility", "20000", "25000", "processing fee", "2.00"],
      ),
    ],
  },
  {
    id: "loans-gold",
    title: "Gold Loans — Valuation and Repayment",
    url: "https://www.au.bank.in/personal-banking/gold-loan",
    pageType: "html",
    section: "Loans",
    lastVerified: VERIFIED,
    summary:
      "Gold loans are secured against 18- to 22-carat jewellery, with a demo interest rate from 9.00% per annum, up to 75% loan-to-value and 12-month tenure. The gold is stored in a bank vault.",
    summaryHi:
      "गोल्ड लोन 18 से 22 कैरेट के गहनों के बदले मिलता है। डेमो ब्याज दर 9.00% प्रति वर्ष से, 75% तक लोन-टू-वैल्यू और 12 महीने की अवधि। सोना बैंक की तिजोरी में रखा जाता है।",
    summaryHinglish:
      "Gold loan 18 se 22 carat jewellery ke against milta hai. Demo interest rate 9.00% per annum se, 75% tak LTV aur 12 month tenure. Sona bank vault mein rakha jata hai.",
    keywords: ["gold loan", "jewellery", "ltv", "rate", "repayment", "gold"],
    chunks: [
      chunk(
        "gold.features",
        "loans-gold",
        "Loan against gold",
        "features",
        "A gold loan is available against 18-, 20- and 22-carat jewellery. The illustrative rate starts at 9.00% per annum, and the loan can be up to 75% of the assessed value. Tenure is up to 12 months with bullet repayment or monthly interest servicing. The pledged gold is held in a bank vault and returned after closure.",
        ["gold loan rate", "9.00", "75 percent", "12 months", "ltv", "vault"],
      ),
      chunk(
        "gold.documents",
        "loans-gold",
        "Documents and valuation",
        "documents",
        "Applicants need PAN, Aadhaar or another accepted KYC document, a photograph and proof of the gold's ownership where available. Valuation happens at the branch in the customer's presence. Making charges and GST are not included in the assessed value.",
        ["gold loan documents", "valuation", "making charges", "gst"],
      ),
    ],
  },
  {
    id: "upi-security",
    title: "UPI and Digital Banking — Limits and Safety",
    url: "https://www.au.bank.in/personal-banking/digital-banking/payments/upi",
    pageType: "html",
    section: "Digital",
    lastVerified: VERIFIED,
    summary:
      "UPI payments have a ₹1 lakh daily limit, with a per-transaction limit of ₹1 lakh. The bank never asks for OTP, PIN or UPI PIN. Fraud should be reported in the app and to the cyber-fraud helpline 1930.",
    summaryHi:
      "UPI भुगतान की दैनिक सीमा ₹1 लाख है। बैंक कभी OTP, PIN या UPI PIN नहीं मांगता। धोखाधड़ी की शिकायत ऐप में और साइबर हेल्पलाइन 1930 पर करें।",
    summaryHinglish:
      "UPI payment ki daily limit ₹1 lakh hai. Bank kabhi OTP, PIN ya UPI PIN nahi maangta. Fraud ki report app mein aur cyber helpline 1930 par karein.",
    keywords: ["upi", "digital", "security", "otp", "pin", "fraud", "1930", "limit"],
    chunks: [
      chunk(
        "upi.limits",
        "upi-security",
        "UPI limits and setup",
        "limits",
        "AU Bank UPI is enabled from the mobile app after selecting the account and setting a UPI PIN. The daily payment limit is ₹1 lakh and the per-transaction limit is ₹1 lakh. A new beneficiary can be paid immediately; the bank may apply additional verification for high-value first-time transfers.",
        ["upi limit", "1 lakh", "new beneficiary", "upi pin", "mobile app"],
      ),
      chunk(
        "upi.safety",
        "upi-security",
        "Safety rules",
        "safety",
        "The bank never calls, emails or messages to ask for an OTP, PIN, CVV, password or UPI PIN. A collect request should be accepted only if you are paying a known recipient; receiving money never requires entering a PIN. If a card is lost, lock it in the app or call customer care immediately.",
        ["never share otp", "upi pin", "collect request", "lost card", "phishing"],
      ),
      chunk(
        "upi.fraud",
        "upi-security",
        "Reporting fraud",
        "fraud",
        "Report an unauthorised transaction immediately in the app and call customer care. For cyber-enabled fraud, report to the national cyber-fraud helpline 1930 and file a complaint at cybercrime.gov.in. Reporting within the first hours improves the chance of freezing the receiving account.",
        ["report fraud", "1930", "cybercrime", "unauthorised transaction", "freeze"],
      ),
    ],
  },
  {
    id: "support",
    title: "Contact Us and Grievance Redressal",
    url: "https://www.au.bank.in/support/contact-us",
    pageType: "html",
    section: "Support",
    lastVerified: VERIFIED,
    summary:
      "Customer care is available on 1800 1200 1200 and customercare@aubank.in. Complaints can be escalated to the nodal officer and then to the RBI Ombudsman if unresolved within 30 days.",
    summaryHi:
      "ग्राहक सेवा 1800 1200 1200 और customercare@aubank.in पर उपलब्ध है। 30 दिन में समाधान न होने पर शिकायत RBI लोकपाल तक की जा सकती है।",
    summaryHinglish:
      "Customer care 1800 1200 1200 aur customercare@aubank.in par available hai. 30 din mein solution na mile to complaint RBI Ombudsman tak ja sakti hai.",
    keywords: ["support", "contact", "customer care", "complaint", "grievance", "ombudsman"],
    chunks: [
      chunk(
        "support.channels",
        "support",
        "Customer-care channels",
        "channels",
        "AU Bank customer care is available on 1800 1200 1200 and at customercare@aubank.in. The mobile app has a secure chat and a callback request. Branch addresses and timings are listed in the branch locator. The bank does not ask for OTP, PIN or CVV on any support channel.",
        ["customer care number", "1800 1200 1200", "email", "branch locator", "callback"],
      ),
      chunk(
        "support.escalation",
        "support",
        "Grievance escalation",
        "escalation",
        "A complaint is acknowledged with a reference number. If it is not resolved within 30 days, the customer can escalate to the bank's nodal officer and then to the RBI Ombudsman under the Integrated Ombudsman Scheme. The complaint must include the account number, the issue, the expected resolution, and supporting documents.",
        ["complaint", "30 days", "nodal officer", "rbi ombudsman", "reference number"],
      ),
    ],
  },
  {
    id: "security",
    title: "Stay Safe from Phishing and Fraud",
    url: "https://www.au.bank.in/safe-banking-page",
    pageType: "html",
    section: "Security",
    lastVerified: VERIFIED,
    summary:
      "AU Bank never asks for OTP, PIN, CVV or passwords. Phishing links, fake collect requests and screen-sharing apps are the most common fraud routes. Lost cards can be locked in the app instantly.",
    summaryHi:
      "AU बैंक कभी OTP, PIN, CVV या पासवर्ड नहीं मांगता। फिशिंग लिंक, फर्जी कलेक्ट रिक्वेस्ट और स्क्रीन-शेयरिंग ऐप सबसे आम धोखाधड़ी के तरीके हैं।",
    summaryHinglish:
      "AU Bank kabhi OTP, PIN, CVV ya password nahi maangta. Phishing links, fake collect requests aur screen-sharing apps sabse common fraud routes hain.",
    keywords: ["fraud", "phishing", "otp", "cvv", "safe", "scam"],
    chunks: [
      chunk(
        "security.never",
        "security",
        "What the bank never asks",
        "never-share",
        "AU Bank never asks for an OTP, debit-card PIN, CVV, net-banking password or UPI PIN over a phone call, email, SMS or chat. Never share a screen with someone claiming to be from the bank. No genuine bank process requires a customer to install a remote-access app.",
        ["never share otp", "pin", "cvv", "remote access", "screen sharing", "password"],
      ),
      chunk(
        "security.report",
        "security",
        "If you suspect fraud",
        "report",
        "If you suspect fraud, lock the card in the AU Bank app, reset the digital-banking password, and call 1800 1200 1200. Report cyber fraud to 1930 and file a complaint at cybercrime.gov.in. Change the password from a different, trusted device and check for unfamiliar beneficiaries.",
        ["suspect fraud", "lock card", "reset password", "1930", "unauthorised"],
      ),
    ],
  },
  {
    id: "nri",
    title: "NRE and NRO Accounts for NRIs",
    url: "https://www.au.bank.in/nri-banking",
    pageType: "html",
    section: "NRI",
    lastVerified: VERIFIED,
    summary:
      "NRIs can open NRE accounts for foreign-currency balances and NRO accounts for Indian income. Both require passport, visa or residence proof, overseas and Indian address proof, and PAN or Form 60.",
    summaryHi:
      "NRI विदेशी मुद्रा के लिए NRE और भारत में कमाई के लिए NRO खाता खोल सकते हैं। दोनों के लिए पासपोर्ट, वीज़ा या निवास प्रमाण, विदेशी और भारतीय पता प्रमाण, और PAN या Form 60 चाहिए।",
    summaryHinglish:
      "NRI foreign currency ke liye NRE aur India mein kamai ke liye NRO account khol sakte hain. Dono ke liye passport, visa/residence proof, overseas aur Indian address proof, aur PAN ya Form 60 chahiye.",
    keywords: ["nri", "nre", "nro", "remittance", "foreign currency"],
    chunks: [
      chunk(
        "nri.accounts",
        "nri",
        "NRE and NRO",
        "accounts",
        "An NRE account holds foreign-currency earnings converted to rupees; the balance and interest are fully repatriable. An NRO account holds income earned in India, such as rent or dividends, and is partially repatriable. Both require KYC and an Indian address proof.",
        ["nre meaning", "nro meaning", "repatriable", "foreign currency", "rent income"],
      ),
      chunk(
        "nri.rates",
        "nri",
        "Rates and remittances",
        "rates",
        "NRE savings deposits earn the same published savings rates as resident accounts in this demo snapshot. NRO deposits earn the same fixed-deposit rate card as resident fixed deposits. Inward remittances are received through the bank's correspondent partners; outward remittances need supporting documents.",
        ["nri rates", "inward remittance", "outward remittance", "nre savings"],
      ),
    ],
  },
  {
    id: "fastag",
    title: "FASTag — Issuance and Recharge",
    url: "https://www.au.bank.in/personal-banking/digital-banking/payments/fastag",
    pageType: "html",
    section: "Payments",
    lastVerified: VERIFIED,
    summary:
      "AU FASTag is a rechargeable tag for toll payments. The demo issuance fee is ₹100, with a ₹200 refundable security deposit and a ₹150 minimum first recharge. Tags can be recharged in the app or at a branch.",
    summaryHi:
      "AU FASTag टोल भुगतान के लिए रिचार्ज करने योग्य टैग है। डेमो में जारी करने का शुल्क ₹100, ₹200 वापसी योग्य सुरक्षा जमा और पहली रिचार्ज की न्यूनतम राशि ₹150 है। टैग ऐप या शाखा से रिचार्ज किया जा सकता है।",
    summaryHinglish:
      "AU FASTag toll payments ke liye rechargeable tag hai. Demo issuance fee ₹100, ₹200 refundable security deposit aur minimum first recharge ₹150 hai. Tag app ya branch se recharge kar sakte hain.",
    keywords: ["fastag", "toll", "recharge", "tag", "vehicle"],
    chunks: [
      chunk(
        "fastag.issuance",
        "fastag",
        "Issuance",
        "issuance",
        "A FASTag is linked to the vehicle's registration number and affixed to the windscreen. Issuance costs ₹100, with a refundable security deposit of ₹200 and a minimum first recharge of ₹150. Customers need the vehicle registration certificate, KYC documents and a photograph of the vehicle.",
        ["fastag cost", "100", "200", "150", "rc", "windscreen"],
      ),
      chunk(
        "fastag.recharge",
        "fastag",
        "Recharge and support",
        "recharge",
        "A FASTag can be recharged through the AU Bank app, net banking, UPI or at a branch. Toll transactions are debited automatically at the plaza. Low-balance alerts are sent by SMS. A lost or damaged tag can be replaced at a branch after deactivation.",
        ["fastag recharge", "upi", "low balance", "replace tag"],
      ),
    ],
  },
  {
    id: "insurance",
    title: "Insurance Distribution",
    url: "https://www.au.bank.in/personal-banking/insurance-service/apply-for-insurance",
    pageType: "html",
    section: "Insurance",
    lastVerified: VERIFIED,
    summary:
      "AU Bank distributes life, health and motor insurance from partner insurers. The bank is a distributor, not the insurer; claims and underwriting are handled by the insurer named in the policy.",
    summaryHi:
      "AU बैंक पार्टनर बीमा कंपनियों की जीवन, स्वास्थ्य और मोटर बीमा बेचता है। बैंक वितरक है, बीमाकर्ता नहीं; क्लेम और अंडरराइटिंग पॉलिसी में नामित बीमा कंपनी संभालती है।",
    summaryHinglish:
      "AU Bank partner insurers ki life, health aur motor insurance distribute karta hai. Bank distributor hai, insurer nahi; claims aur underwriting policy mein named insurer karta hai.",
    keywords: ["insurance", "life", "health", "motor", "policy", "claims"],
    chunks: [
      chunk(
        "insurance.role",
        "insurance",
        "Bank as a distributor",
        "role",
        "AU Bank distributes life, health and motor insurance products from partner insurers. The bank does not underwrite the policy or decide claims. The policy document names the insurer, the cover, the exclusions and the claim process. A sale of insurance is not a condition for any bank product.",
        ["bancassurance", "insurer", "underwriting", "claims", "policy"],
      ),
      chunk(
        "insurance.claims",
        "insurance",
        "Claims",
        "claims",
        "Claims are filed with the insurer, not the bank. Health claims are usually cashless at a network hospital or reimbursement-based elsewhere. Motor claims need an FIR for third-party damage. Policyholders should read the waiting periods and exclusions in the policy document.",
        ["health claim", "cashless", "motor claim", "fir", "waiting period"],
      ),
    ],
  },
];

export const CORPUS_FACTS: CorpusFact[] = [
  {
    id: "fact.savings.min-balance-metro",
    pageId: "savings-overview",
    chunkId: "savings.balance",
    product: "AU Savings Account",
    attribute: "Minimum average monthly balance (metro)",
    value: "₹2,500",
    valueNum: 2500,
    unit: "INR",
  },
  {
    id: "fact.savings.min-balance-semi",
    pageId: "savings-overview",
    chunkId: "savings.balance",
    product: "AU Savings Account",
    attribute: "Minimum average monthly balance (semi-urban/rural)",
    value: "₹1,000",
    valueNum: 1000,
    unit: "INR",
  },
  {
    id: "fact.digital.zero-balance",
    pageId: "savings-digital",
    chunkId: "digital.balance",
    product: "AU Digital Savings Account",
    attribute: "Average monthly balance",
    value: "₹0",
    valueNum: 0,
    unit: "INR",
  },
  {
    id: "fact.savings.rate-1",
    pageId: "savings-overview",
    chunkId: "savings.interest",
    product: "AU Savings Account",
    attribute: "Interest up to ₹1 lakh",
    value: "3.50% p.a.",
    valueNum: 3.5,
    unit: "%",
  },
  {
    id: "fact.savings.rate-2",
    pageId: "savings-overview",
    chunkId: "savings.interest",
    product: "AU Savings Account",
    attribute: "Interest above ₹1 lakh up to ₹10 lakh",
    value: "6.00% p.a.",
    valueNum: 6,
    unit: "%",
  },
  {
    id: "fact.savings.rate-3",
    pageId: "savings-overview",
    chunkId: "savings.interest",
    product: "AU Savings Account",
    attribute: "Interest above ₹10 lakh",
    value: "7.00% p.a.",
    valueNum: 7,
    unit: "%",
  },
  {
    id: "fact.savings.credit",
    pageId: "savings-overview",
    chunkId: "savings.interest",
    product: "AU Savings Account",
    attribute: "Interest credit frequency",
    value: "Quarterly",
  },
  {
    id: "fact.fd.min",
    pageId: "fd",
    chunkId: "fd.tenure",
    product: "AU Fixed Deposit",
    attribute: "Minimum deposit",
    value: "₹1,000",
    valueNum: 1000,
    unit: "INR",
  },
  {
    id: "fact.fd.tenure",
    pageId: "fd",
    chunkId: "fd.tenure",
    product: "AU Fixed Deposit",
    attribute: "Tenure",
    value: "7 days to 10 years",
    qualifier: "7 days to 120 months",
  },
  {
    id: "fact.fd.rate-1y",
    pageId: "fd",
    chunkId: "fd.rates",
    product: "AU Fixed Deposit",
    attribute: "Rate for 1–2 years",
    value: "7.25% p.a.",
    valueNum: 7.25,
    unit: "%",
  },
  {
    id: "fact.fd.rate-2y",
    pageId: "fd",
    chunkId: "fd.rates",
    product: "AU Fixed Deposit",
    attribute: "Rate for 2–3 years",
    value: "7.50% p.a.",
    valueNum: 7.5,
    unit: "%",
  },
  {
    id: "fact.fd.senior",
    pageId: "fd",
    chunkId: "fd.rates",
    product: "AU Fixed Deposit",
    attribute: "Senior-citizen addition",
    value: "0.50% p.a. extra",
    valueNum: 0.5,
    unit: "%",
  },
  {
    id: "fact.fd.premature",
    pageId: "fd",
    chunkId: "fd.withdrawal",
    product: "AU Fixed Deposit",
    attribute: "Premature-withdrawal penalty",
    value: "0.50%",
    valueNum: 0.5,
    unit: "%",
  },
  {
    id: "fact.fd.insurance",
    pageId: "fd",
    chunkId: "fd.insurance",
    product: "AU Deposits",
    attribute: "DICGC insurance cover",
    value: "₹5 lakh",
    valueNum: 500000,
    unit: "INR",
    qualifier: "per depositor per bank",
  },
  {
    id: "fact.rd.min",
    pageId: "rd",
    chunkId: "rd.features",
    product: "AU Recurring Deposit",
    attribute: "Minimum monthly instalment",
    value: "₹500",
    valueNum: 500,
    unit: "INR",
  },
  {
    id: "fact.rd.rate",
    pageId: "rd",
    chunkId: "rd.features",
    product: "AU Recurring Deposit",
    attribute: "Interest rate",
    value: "7.00% p.a.",
    valueNum: 7,
    unit: "%",
  },
  {
    id: "fact.fees.balance",
    pageId: "fees",
    chunkId: "fees.balance",
    product: "AU Savings Account",
    attribute: "Balance-shortfall charge",
    value: "₹100 per month",
    valueNum: 100,
    unit: "INR",
  },
  {
    id: "fact.fees.cash",
    pageId: "fees",
    chunkId: "fees.balance",
    product: "AU Savings Account",
    attribute: "Free branch cash deposits",
    value: "3 per month",
    valueNum: 3,
  },
  {
    id: "fact.fees.card",
    pageId: "fees",
    chunkId: "fees.cards",
    product: "AU Debit Card",
    attribute: "Annual fee",
    value: "₹150",
    valueNum: 150,
    unit: "INR",
  },
  {
    id: "fact.fees.replacement",
    pageId: "fees",
    chunkId: "fees.cards",
    product: "AU Debit Card",
    attribute: "Replacement fee",
    value: "₹200",
    valueNum: 200,
    unit: "INR",
  },
  {
    id: "fact.fees.closure",
    pageId: "fees",
    chunkId: "fees.closure",
    product: "AU Savings Account",
    attribute: "Closure within 12 months",
    value: "₹500",
    valueNum: 500,
    unit: "INR",
  },
  {
    id: "fact.debit.atm",
    pageId: "debit-card",
    chunkId: "debit.limits",
    product: "AU Debit Card",
    attribute: "Daily ATM limit",
    value: "₹25,000",
    valueNum: 25000,
    unit: "INR",
  },
  {
    id: "fact.debit.pos",
    pageId: "debit-card",
    chunkId: "debit.limits",
    product: "AU Debit Card",
    attribute: "Daily purchase limit",
    value: "₹1,00,000",
    valueNum: 100000,
    unit: "INR",
  },
  {
    id: "fact.debit.contactless",
    pageId: "debit-card",
    chunkId: "debit.limits",
    product: "AU Debit Card",
    attribute: "Contactless tap limit",
    value: "₹5,000",
    valueNum: 5000,
    unit: "INR",
  },
  {
    id: "fact.credit.altura-income",
    pageId: "credit-card",
    chunkId: "credit.eligibility",
    product: "AU Altura Credit Card",
    attribute: "Minimum monthly income",
    value: "₹25,000",
    valueNum: 25000,
    unit: "INR",
  },
  {
    id: "fact.credit.zenith-income",
    pageId: "credit-card",
    chunkId: "credit.eligibility",
    product: "AU Zenith Credit Card",
    attribute: "Minimum monthly income",
    value: "₹75,000",
    valueNum: 75000,
    unit: "INR",
  },
  {
    id: "fact.credit.altura-fee",
    pageId: "credit-card",
    chunkId: "credit.fees",
    product: "AU Altura Credit Card",
    attribute: "Annual fee",
    value: "₹499",
    valueNum: 499,
    unit: "INR",
  },
  {
    id: "fact.home.rate",
    pageId: "loans-home",
    chunkId: "home.rates",
    product: "AU Home Loan",
    attribute: "Starting interest rate",
    value: "8.50% p.a.",
    valueNum: 8.5,
    unit: "%",
  },
  {
    id: "fact.home.processing",
    pageId: "loans-home",
    chunkId: "home.rates",
    product: "AU Home Loan",
    attribute: "Processing fee",
    value: "0.50% of loan",
    valueNum: 0.5,
    unit: "%",
    qualifier: "minimum ₹5,000",
  },
  {
    id: "fact.home.income",
    pageId: "loans-home",
    chunkId: "home.eligibility",
    product: "AU Home Loan",
    attribute: "Minimum monthly income (salaried)",
    value: "₹25,000",
    valueNum: 25000,
    unit: "INR",
  },
  {
    id: "fact.personal.max",
    pageId: "loans-personal",
    chunkId: "personal.features",
    product: "AU Personal Loan",
    attribute: "Maximum amount",
    value: "₹50 lakh",
    valueNum: 5000000,
    unit: "INR",
  },
  {
    id: "fact.personal.rate",
    pageId: "loans-personal",
    chunkId: "personal.features",
    product: "AU Personal Loan",
    attribute: "Starting interest rate",
    value: "10.25% p.a.",
    valueNum: 10.25,
    unit: "%",
  },
  {
    id: "fact.gold.rate",
    pageId: "loans-gold",
    chunkId: "gold.features",
    product: "AU Gold Loan",
    attribute: "Starting interest rate",
    value: "9.00% p.a.",
    valueNum: 9,
    unit: "%",
  },
  {
    id: "fact.gold.ltv",
    pageId: "loans-gold",
    chunkId: "gold.features",
    product: "AU Gold Loan",
    attribute: "Loan-to-value",
    value: "up to 75%",
    valueNum: 75,
    unit: "%",
  },
  {
    id: "fact.upi.limit",
    pageId: "upi-security",
    chunkId: "upi.limits",
    product: "AU UPI",
    attribute: "Daily payment limit",
    value: "₹1 lakh",
    valueNum: 100000,
    unit: "INR",
  },
  {
    id: "fact.support.phone",
    pageId: "support",
    chunkId: "support.channels",
    product: "AU Customer Care",
    attribute: "Phone",
    value: "1800 1200 1200",
  },
  {
    id: "fact.security.fraud",
    pageId: "security",
    chunkId: "security.report",
    product: "Cyber fraud",
    attribute: "National helpline",
    value: "1930",
  },
  {
    id: "fact.fastag.issuance",
    pageId: "fastag",
    chunkId: "fastag.issuance",
    product: "AU FASTag",
    attribute: "Issuance fee",
    value: "₹100",
    valueNum: 100,
    unit: "INR",
  },
];

/* ── Indexes and helpers ────────────────────────────────────────────────── */

const pageByIdMap = new Map(CORPUS_PAGES.map((page) => [page.id, page]));
const chunkByIdMap = new Map<string, { chunk: CorpusChunk; page: CorpusPage }>();
for (const page of CORPUS_PAGES) {
  for (const item of page.chunks) chunkByIdMap.set(item.id, { chunk: item, page });
}
const factByChunkMap = new Map<string, CorpusFact[]>();
for (const fact of CORPUS_FACTS) {
  const list = factByChunkMap.get(fact.chunkId) ?? [];
  list.push(fact);
  factByChunkMap.set(fact.chunkId, list);
}

export function pageById(id: string): CorpusPage | undefined {
  return pageByIdMap.get(id);
}

export function chunkById(id: string): CorpusChunk | undefined {
  return chunkByIdMap.get(id)?.chunk;
}

export function pageForChunk(id: string): CorpusPage | undefined {
  return chunkByIdMap.get(id)?.page;
}

export function allChunks(): CorpusChunk[] {
  return [...chunkByIdMap.values()].map((entry) => entry.chunk);
}

export function factsForChunks(chunkIds: string[]): CorpusFact[] {
  const unique = [...new Set(chunkIds)];
  return unique.flatMap((id) => factByChunkMap.get(id) ?? []);
}

export function citationForChunk(chunkId: string): Citation | null {
  const entry = chunkByIdMap.get(chunkId);
  if (!entry) return null;
  const { chunk: item, page } = entry;
  const anchor = item.anchor ? `#${item.anchor}` : "";
  return {
    id: item.id,
    title: `${page.title} — ${item.heading}`,
    url: `${page.url}${anchor}`,
    snippet: trim(item.text, 240),
    lastVerified: page.lastVerified,
    pageType: page.pageType,
  };
}

export function citationsForChunks(chunkIds: string[]): Citation[] {
  return [...new Set(chunkIds)]
    .map((id) => citationForChunk(id))
    .filter((citation): citation is Citation => citation !== null);
}

export function localizedSummary(page: CorpusPage, lang: Lang): string {
  if (lang === "hi" && page.summaryHi) return page.summaryHi;
  if (lang === "hinglish" && page.summaryHinglish) return page.summaryHinglish;
  return page.summary;
}

/**
 * Language-aware expansion of Hinglish/Devanagari query terms into the
 * English vocabulary used by the source pages. Kept as data so it is easy for
 * a content editor to extend without touching retrieval code.
 */
export const QUERY_SYNONYMS: Record<string, string[]> = {
  khata: ["account"],
  खाता: ["account"],
  खाते: ["account"],
  खातों: ["account"],
  khate: ["account"],
  khatein: ["account"],
  bachat: ["savings"],
  बचत: ["savings"],
  bachatkhata: ["savings account"],
  paisa: ["money", "amount"],
  पैसा: ["money", "amount"],
  paise: ["money", "amount"],
  पैसे: ["money", "amount"],
  balance: ["balance"],
  बैलेंस: ["balance"],
  minimum: ["minimum"],
  न्यूनतम: ["minimum"],
  maximum: ["maximum"],
  अधिकतम: ["maximum"],
  kitna: ["how much", "limit"],
  कितना: ["how much", "limit"],
  kitni: ["how much", "limit"],
  कितनी: ["how much", "limit"],
  kitne: ["how much", "limit"],
  कितने: ["how much", "limit"],
  chahiye: ["required", "need"],
  चाहिए: ["required", "need"],
  dastavez: ["documents"],
  दस्तावेज़: ["documents"],
  दस्तावेज: ["documents"],
  dastavej: ["documents"],
  kholna: ["open", "opening"],
  खोलना: ["open", "opening"],
  kholne: ["open", "opening"],
  खोलने: ["open", "opening"],
  byaj: ["interest"],
  ब्याज: ["interest"],
  shulk: ["charges", "fees"],
  शुल्क: ["charges", "fees"],
  shulka: ["charges", "fees"],
  jama: ["deposit"],
  जमा: ["deposit"],
  avadhi: ["tenure", "duration"],
  अवधि: ["tenure", "duration"],
  bharosa: ["trust", "verified"],
  sahi: ["suitable", "right"],
  सही: ["suitable", "right"],
  kaunsa: ["which"],
  कौनसा: ["which"],
  कौन: ["which", "who"],
  kounsa: ["which"],
  kaun: ["which", "who"],
  tarika: ["process", "how"],
  tareeka: ["process", "how"],
  prakriya: ["process"],
  प्रक्रिया: ["process"],
  samay: ["time", "tenure"],
  समय: ["time", "tenure"],
  rupaye: ["rupees", "amount"],
  रुपये: ["rupees", "amount"],
  lakh: ["lakh"],
  करोड़: ["crore"],
  crore: ["crore"],
  udhar: ["loan", "credit"],
  ऋण: ["loan"],
  karz: ["loan"],
  बीमा: ["insurance"],
  beema: ["insurance"],
  nivesh: ["investment"],
  निवेश: ["investment"],
  suraksha: ["security", "safety"],
  सुरक्षा: ["security", "safety"],
  dhokha: ["fraud", "scam"],
  धोखाधड़ी: ["fraud"],
  madad: ["support", "help"],
  मदद: ["support", "help"],
  sampark: ["contact"],
  संपर्क: ["contact"],
  jankari: ["information", "details"],
  जानकारी: ["information", "details"],
  batao: ["tell", "explain"],
  बताओ: ["tell", "explain"],
  matlab: ["meaning"],
  मतलब: ["meaning"],
  kya: ["what"],
  क्या: ["what"],
  senior: ["senior citizen"],
  वरिष्ठ: ["senior citizen"],
  nagarik: ["citizen"],
  नागरिक: ["citizen"],
  नागरिकों: ["citizen"],
  atirikt: ["extra", "additional"],
  अतिरिक्त: ["extra", "additional"],
  milta: ["get", "receive"],
  मिलता: ["get", "receive"],
  rate: ["rate", "interest"],
  dar: ["rate"],
  दर: ["rate"],
  card: ["card"],
  कार्ड: ["card"],
  kho: ["lost"],
  खो: ["lost"],
  gaya: ["lost", "gone"],
  गया: ["lost", "gone"],
  block: ["block", "lost card"],
  ब्लॉक: ["block"],
  documents: ["documents"],
  दस्तावेज़ों: ["documents"],
  charges: ["charges", "fees"],
  शुल्कों: ["charges", "fees"],
  fraud: ["fraud"],
  report: ["report"],
  रिपोर्ट: ["report"],
};

export const EN_STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "and",
  "or",
  "but",
  "to",
  "of",
  "in",
  "on",
  "at",
  "for",
  "from",
  "with",
  "about",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "being",
  "do",
  "does",
  "did",
  "can",
  "could",
  "should",
  "would",
  "will",
  "my",
  "me",
  "i",
  "we",
  "you",
  "your",
  "it",
  "this",
  "that",
  "these",
  "those",
  "there",
  "here",
  "its",
  "their",
  "them",
  "they",
  "his",
  "her",
  "our",
  "us",
  "please",
  "kindly",
  "what",
  "which",
  "who",
  "how",
  "when",
  "where",
  "why",
  "if",
  "then",
  "than",
  "so",
  "also",
  "any",
  "all",
  "some",
  "much",
  "many",
  "more",
  "most",
  "please",
  "tell",
  "give",
  "want",
  "need",
  "know",
  "kya",
  "hai",
  "hain",
  "ka",
  "ki",
  "ke",
  "ko",
  "se",
  "par",
  "aur",
  "ya",
  "mera",
  "meri",
  "mujhe",
  "main",
  "kaise",
  "kitna",
  "kitni",
  "kitne",
  "chahiye",
  "karo",
  "karein",
  "batao",
  "bataiye",
  "ke liye",
  "liye",
  "ho",
  "hota",
  "hoti",
  "ek",
  "bhi",
  "nahi",
  "koi",
  "kuch",
]);

function trim(value: string, length: number): string {
  if (value.length <= length) return value;
  return `${value.slice(0, length - 1).trimEnd()}…`;
}

/** Ranked suggested questions used by search/chat empty states. */
export const CORPUS_SUGGESTIONS: Record<Lang, string[]> = {
  en: [
    "What documents do I need to open a savings account?",
    "What is the minimum balance for a savings account?",
    "Fixed deposit rates for senior citizens",
    "How do I block a lost debit card?",
    "What are the charges on the savings account?",
    "How do I report UPI fraud?",
    "Home loan eligibility for salaried applicants",
    "Can I open a zero-balance digital account?",
  ],
  hi: [
    "बचत खाता खोलने के लिए कौन से दस्तावेज़ चाहिए?",
    "बचत खाते में न्यूनतम बैलेंस कितना है?",
    "वरिष्ठ नागरिकों के लिए FD दरें",
    "खोया हुआ डेबिट कार्ड कैसे ब्लॉक करें?",
    "बचत खाते पर क्या शुल्क लगते हैं?",
    "UPI धोखाधड़ी की रिपोर्ट कैसे करें?",
    "वेतनभोगी आवेदकों के लिए होम लोन पात्रता",
    "क्या मैं जीरो-बैलेंस डिजिटल खाता खोल सकता हूँ?",
  ],
  hinglish: [
    "Savings account kholne ke liye kya documents chahiye?",
    "Savings account mein minimum balance kitna hai?",
    "Senior citizens ke liye FD rate kya hai?",
    "Kho gaya debit card kaise block karein?",
    "Savings account par charges kya hain?",
    "UPI fraud report kaise karein?",
    "Salaried applicants ke liye home loan eligibility",
    "Kya zero-balance digital account khul sakta hai?",
  ],
};
