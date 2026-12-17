import type { ReactNode } from "react";
import { ArrowUp, ArrowUpRight } from "lucide-react";
import { Reveal } from "./ui";
import { Logo } from "./Logo";

const HARD_QUESTIONS = [
  {
    label: "A fee question",
    question: "What happens if my average monthly balance falls below ₹2,500?",
  },
  {
    label: "A document question",
    question: "Can a minor open a savings account, and what documents are needed?",
  },
  {
    label: "A safety question",
    question: "Someone asked me to approve a UPI collect request — is that safe?",
  },
  {
    label: "A handoff question",
    question: "I lost my debit card. Block it for me.",
  },
];

export function Closing({ onAsk }: { onAsk: (question: string, lang: string) => void }): ReactNode {
  return (
    <>
      <section className="closing" id="ask">
        <div className="shell closing__inner">
          <Reveal className="closing__copy">
            <h2>Ask something it shouldn&rsquo;t know.</h2>
            <p>
              Watch retrieval, the verifier and the handoff in the open. If the answer isn&rsquo;t
              in the indexed pages, Sahaj says so and points to the nearest official page.
            </p>
            <a className="button button--primary" href="#console">
              Open the console
              <ArrowUp size={14} />
            </a>
          </Reveal>

          <div className="closing__questions">
            {HARD_QUESTIONS.map((item) => (
              <button type="button" key={item.label} onClick={() => onAsk(item.question, "en")}>
                <span>{item.label}</span>
                <strong>{item.question}</strong>
              </button>
            ))}
          </div>
        </div>
      </section>

      <footer className="footer">
        <div className="shell">
          <div className="footer__grid">
            <div className="footer__brand">
              <Logo size={22} />
              <p>
                Public-information assistant for AU Bank. Answers are built from the bank&rsquo;s
                own pages, with the source attached.
              </p>
            </div>

            <div className="footer__col">
              <h3>Product</h3>
              <a href="#console">Ask Sahaj</a>
              <a href="#coverage">Products</a>
              <a href="#how-it-works">How it works</a>
            </div>

            <div className="footer__col">
              <h3>Project</h3>
              <a href="#trust">Guardrails</a>
              <a href="#build">Developers</a>
              <a href="https://github.com/xyushman/Sahaj" target="_blank" rel="noreferrer">
                Source <ArrowUpRight size={11} />
              </a>
            </div>

            <div className="footer__col">
              <h3>Official</h3>
              <a href="https://www.au.bank.in/" target="_blank" rel="noreferrer">
                AU Bank <ArrowUpRight size={11} />
              </a>
              <a href="https://www.au.bank.in/support/contact-us" target="_blank" rel="noreferrer">
                Contact AU <ArrowUpRight size={11} />
              </a>
              <a href="https://cybercrime.gov.in/" target="_blank" rel="noreferrer">
                Report cyber fraud <ArrowUpRight size={11} />
              </a>
            </div>
          </div>

          <div className="footer__fine">
            <p>
              Prototype for the AUreka AI Discovery Challenge. Content is a curated public snapshot;
              figures are illustrative and must be verified on the official page. Sahaj is not
              affiliated with AU Small Finance Bank and does not provide financial advice.
            </p>
            <a href="#top">
              Back to top <ArrowUp size={11} />
            </a>
          </div>
        </div>
      </footer>
    </>
  );
}
