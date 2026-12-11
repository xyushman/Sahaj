import type { ReactNode } from "react";
import { ArrowUp, BadgeCheck, Github, ShieldCheck, Sparkles } from "lucide-react";
import { Reveal } from "./ui";

const HARD_QUESTIONS = [
  { label: "A fee question", question: "What happens if my average monthly balance falls below ₹2,500?" },
  { label: "A document question", question: "Can a minor open a savings account, and what documents are needed?" },
  { label: "A safety question", question: "Someone asked me to share a UPI collect request — is that safe?" },
  { label: "A handoff question", question: "I lost my debit card. Block it for me." },
];

export function Closing({
  onAsk,
}: {
  onAsk: (question: string, lang: string) => void;
}): ReactNode {
  return (
    <>
      <section className="closing" id="ask">
        <div className="closing__glow" aria-hidden="true" />
        <div className="shell closing__inner">
          <Reveal>
            <span className="kicker kicker--green">
              <Sparkles size={13} /> The only test that matters
            </span>
            <h2>
              Ask it something <em>hard.</em>
            </h2>
            <p>
              Watch the retrieval, the verifier and the handoff in public. If it does not know, it
              will tell you — with the nearest official page, not a confident guess.
            </p>
            <div className="closing__questions">
              {HARD_QUESTIONS.map((item) => (
                <button
                  type="button"
                  key={item.label}
                  onClick={() => onAsk(item.question, "en")}
                >
                  <span className="mono">{item.label}</span>
                  <strong>{item.question}</strong>
                  <ArrowUp size={14} />
                </button>
              ))}
            </div>
            <a className="button button--primary" href="#console">
              Open the console
              <ArrowUp size={15} />
            </a>
          </Reveal>
        </div>
      </section>

      <footer className="footer">
        <div className="shell">
          <div className="footer__top">
            <div className="footer__brand">
              <span className="brand__mark" aria-hidden="true">
                <svg viewBox="0 0 40 40" role="img">
                  <path d="M6 27c7-1.6 8.4-14 16.4-14 4.6 0 7.2 3.4 8.9 9" />
                  <circle cx="33" cy="9" r="2.6" />
                </svg>
              </span>
              <div>
                <strong>sahaj</strong>
                <small>Ask AU anything — in any language — with receipts.</small>
              </div>
            </div>
            <div className="footer__links">
              <a href="#console">Console</a>
              <a href="#how-it-works">How it decides</a>
              <a href="#receipts">Receipts</a>
              <a href="#trust">Trust</a>
              <a href="https://www.au.bank.in/" target="_blank" rel="noreferrer">
                AU Bank official <ArrowUp size={11} />
              </a>
            </div>
          </div>

          <div className="footer__meta">
            <p>
              <ShieldCheck size={13} /> Prototype for the AUreka AI Discovery Challenge. Content is a
              curated public snapshot; figures are illustrative and must be verified on the official
              page. Sahaj is not affiliated with AU Small Finance Bank and does not provide financial
              advice.
            </p>
            <div>
              <span>
                <BadgeCheck size={12} /> Grounded by design
              </span>
              <span className="mono">Sahaj · v0.2 · 2026</span>
            </div>
          </div>

          <div className="footer__fine">
            <span>
              <Github size={12} /> Built in the open — typed contracts, tests and a benchmark in the
              repo.
            </span>
            <a href="#top">
              Back to top <ArrowUp size={11} />
            </a>
          </div>
        </div>
      </footer>
    </>
  );
}
