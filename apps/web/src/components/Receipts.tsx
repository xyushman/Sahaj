import type { ReactNode } from "react";
import { ArrowUpRight, BadgeCheck, FileText, Globe2, ShieldCheck } from "lucide-react";
import { CountUp, Reveal, SectionHeading } from "./ui";
import SpotlightCard from "./reactbits/SpotlightCard";

const RECEIPTS = [
  {
    id: "documents",
    title: "Documents Required to Open an Account",
    section: "Accounts · KYC",
    url: "https://www.au.bank.in/personal-banking/accounts/documents#resident",
    quote:
      "Carry a PAN card, an accepted address proof such as a passport, driving licence, electricity bill or rent agreement, one recent passport-size photograph, and your signature.",
    facts: ["PAN mandatory", "Aadhaar e-KYC", "3 resident proofs"],
    type: "WEB",
    color: "rgba(122, 60, 255, 0.28)",
  },
  {
    id: "balance",
    title: "Savings Accounts — Average Monthly Balance",
    section: "Accounts · Pricing",
    url: "https://www.au.bank.in/personal-banking/accounts/savings-account#minimum-balance",
    quote:
      "The standard AU Savings Account requires an average monthly balance of ₹2,500 in metro branches and ₹1,000 in semi-urban and rural branches.",
    facts: ["₹2,500 metro", "₹1,000 semi-urban", "zero-balance digital"],
    type: "WEB",
    color: "rgba(56, 211, 159, 0.22)",
  },
  {
    id: "fd",
    title: "Fixed Deposit — Rate Card",
    section: "Deposits · Rates",
    url: "https://www.au.bank.in/personal-banking/deposits/fixed-deposit#interest-rates",
    quote:
      "Illustrative fixed-deposit rates are 7.25% for 1 to 2 years and 7.50% for 2 to 3 years. Senior citizens receive an additional 0.50% per annum.",
    facts: ["7.50% · 2–3 years", "+0.50% senior", "floating rates"],
    type: "PDF",
    color: "rgba(245, 166, 35, 0.22)",
  },
];

export function Receipts(): ReactNode {
  return (
    <section className="section receipts" id="receipts">
      <div className="shell">
        <SectionHeading
          kicker="Receipts"
          title={
            <>
              Every claim has an <em>address.</em>
            </>
          }
          lead="No orphan sentences. An answer card carries the exact chunk, the official URL and the last verification date, so a customer can check the bank's own page in one click."
        />

        <div className="receipts__grid">
          {RECEIPTS.map((receipt, index) => (
            <Reveal delay={index * 0.07} key={receipt.id}>
              <SpotlightCard
                className="receipt-card"
                spotlightColor={receipt.color}
                intensity={0.85}
                borderGlow={0.55}
                theme="light"
              >
                <div className="receipt-card__top">
                  <span className="filetype filetype--html">{receipt.type}</span>
                  <span className="receipt-card__section">{receipt.section}</span>
                </div>
                <h3>{receipt.title}</h3>
                <blockquote>
                  <span className="quote-mark">“</span>
                  {receipt.quote}
                </blockquote>
                <div className="receipt-card__facts">
                  {receipt.facts.map((fact) => (
                    <span key={fact}>
                      <BadgeCheck size={11} /> {fact}
                    </span>
                  ))}
                </div>
                <a
                  href={receipt.url}
                  target="_blank"
                  rel="noreferrer"
                  className="receipt-card__link"
                >
                  <FileText size={13} />
                  <span className="mono">{compactUrl(receipt.url)}</span>
                  <ArrowUpRight size={13} />
                </a>
              </SpotlightCard>
            </Reveal>
          ))}
        </div>

        <Reveal delay={0.1}>
          <div className="receipts__strip">
            <div>
              <CountUp to={100} suffix="%" />
              <span>answers with a citation</span>
            </div>
            <div>
              <CountUp to={3} />
              <span>languages, one index</span>
            </div>
            <div>
              <CountUp to={0} />
              <span>credentials accepted</span>
            </div>
            <div>
              <Globe2 size={18} />
              <span>public au.bank.in pages only</span>
            </div>
            <div>
              <ShieldCheck size={18} />
              <span>every link allowlisted</span>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

function compactUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname.replace("www.", "")}${parsed.pathname}`;
  } catch {
    return url;
  }
}
