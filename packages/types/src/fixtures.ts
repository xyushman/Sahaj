import type { Citation, Journey, SearchResult, WidgetConfig } from "./schemas";

/**
 * Deterministic fixtures used by the mock API, widget Storybook/demo and tests.
 * They are intentionally shaped exactly like the API contract payloads.
 */

export const DEMO_CITATIONS: Citation[] = [
  {
    id: "c1",
    title: "AU Small Finance Bank — Savings Account Fees",
    url: "https://www.au.bank.in/personal-banking/accounts/savings-account",
    snippet:
      "Maintenance charges may apply when the average monthly balance falls below the prescribed minimum.",
    lastVerified: "2026-12-10T02:14:00.000Z",
    pageType: "html",
  },
  {
    id: "c2",
    title: "Schedule of Charges (PDF)",
    url: "https://www.au.bank.in/content/dam/au/schedule-of-charges.pdf",
    snippet: "Senior citizen concessions, where applicable, are listed in the schedule of charges.",
    lastVerified: "2026-12-10T02:14:00.000Z",
    pageType: "pdf",
  },
  {
    id: "c3",
    title: "Fixed Deposit — Interest Rates",
    url: "https://www.au.bank.in/personal-banking/deposits/fixed-deposit",
    snippet:
      "Published fixed-deposit rates by tenure, including the senior-citizen rate where applicable.",
    lastVerified: "2026-12-10T02:14:00.000Z",
    pageType: "html",
  },
  {
    id: "c4",
    title: "Documents Required to Open an Account",
    url: "https://www.au.bank.in/personal-banking/accounts/documents",
    snippet: "KYC documents accepted for resident individuals opening a savings account.",
    lastVerified: "2026-12-10T02:14:00.000Z",
    pageType: "html",
  },
  {
    id: "c5",
    title: "Contact Us & Support",
    url: "https://www.au.bank.in/contact-us",
    snippet: "Official customer-care channels, secure banking support and branch locator.",
    lastVerified: "2026-12-10T02:14:00.000Z",
    pageType: "html",
  },
];

export const DEMO_SEARCH_RESULTS: SearchResult[] = [
  {
    title: "Savings Account — Features & Fees",
    url: "https://www.au.bank.in/personal-banking/accounts/savings-account",
    snippet: "Interest rate, minimum balance, debit card and digital banking features.",
    score: 0.91,
  },
  {
    title: "Schedule of Charges",
    url: "https://www.au.bank.in/content/dam/au/schedule-of-charges.pdf",
    snippet: "Fee schedule including SMS alerts, cash handling and account closure.",
    score: 0.87,
  },
  {
    title: "Fixed Deposit — Interest Rates",
    url: "https://www.au.bank.in/personal-banking/deposits/fixed-deposit",
    snippet: "Published FD rates by tenure, including senior-citizen rates.",
    score: 0.83,
  },
  {
    title: "Documents Required to Open an Account",
    url: "https://www.au.bank.in/personal-banking/accounts/documents",
    snippet: "KYC documents accepted for resident individuals.",
    score: 0.78,
  },
  {
    title: "Contact Us & Support",
    url: "https://www.au.bank.in/contact-us",
    snippet: "Official customer-care channels and branch locator.",
    score: 0.74,
  },
];

export const DEMO_WIDGET_CONFIG: WidgetConfig = {
  version: 1,
  apiVersion: "v1",
  brand: {
    primary: "#D21F26",
    logo: "https://www.au.bank.in/favicon.ico",
    name: "Sahaj",
  },
  placement: {
    position: "bottom-right",
    offset: { x: 20, y: 20 },
    launcher: "bubble",
  },
  languages: ["en", "hi", "hinglish"],
  voice: { input: true, output: false },
  suggestedQuestions: {
    en: [
      "Which savings account suits me?",
      "Documents needed to open an account",
      "Latest schedule of charges",
      "FD rates for senior citizens",
    ],
    hi: [
      "मेरे लिए कौन सा बचत खाता सही है?",
      "खाता खोलने के लिए कौन से दस्तावेज़ चाहिए?",
      "नवीनतम शुल्क सूची",
      "वरिष्ठ नागरिकों के लिए FD दरें",
    ],
    hinglish: [
      "Mere liye kaunsa savings account sahi hai?",
      "Account kholne ke liye kya documents chahiye?",
      "Latest charges kya hain?",
      "Senior citizen ke liye FD rate kya hai?",
    ],
  },
  journeys: ["find-savings-account", "compare-fd-vs-savings"],
  disclaimers: {
    general_info:
      "General information from the AU Bank website — not personalised financial advice.",
  },
  flags: { searchOnlyFallback: true, voiceInput: true, journeys: true },
};

export const DEMO_JOURNEYS: Journey[] = [
  {
    id: "find-savings-account",
    title: "Find a savings account",
    steps: [
      {
        id: "who",
        question: "Who will operate the account?",
        options: [
          { id: "individual", label: "Individual" },
          { id: "joint", label: "Joint account" },
          { id: "minor", label: "Minor / guardian" },
        ],
      },
      {
        id: "priority",
        question: "What matters most to you?",
        options: [
          { id: "rate", label: "Interest rate" },
          { id: "access", label: "Branch and ATM access" },
          { id: "digital", label: "Digital banking" },
        ],
      },
      {
        id: "balance",
        question: "How much can you keep as average monthly balance?",
        options: [
          { id: "low", label: "I want a low minimum" },
          { id: "flexible", label: "Flexible" },
          { id: "premium", label: "Higher balance is fine" },
        ],
      },
    ],
  },
  {
    id: "compare-fd-vs-savings",
    title: "Compare a fixed deposit with savings",
    steps: [
      {
        id: "horizon",
        question: "How long can you lock the money?",
        options: [
          { id: "short", label: "Under 6 months" },
          { id: "medium", label: "6–24 months" },
          { id: "long", label: "Over 24 months" },
        ],
      },
      {
        id: "liquidity",
        question: "How soon might you need the money?",
        options: [
          { id: "anytime", label: "Any time" },
          { id: "planned", label: "I can plan ahead" },
        ],
      },
    ],
  },
];
