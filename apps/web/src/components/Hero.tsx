import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { motion } from "motion/react";
import { BadgeCheck, FileText, Search, ShieldCheck } from "lucide-react";
import { DEMO_SCRIPTS } from "../data/showcase";

const CHIPS = [
  "Documents to open an account",
  "Minimum balance",
  "FD rates for 2–3 years",
  "Block a lost debit card",
];

const SCRIPT = DEMO_SCRIPTS[0]!;

export function Hero({ onAsk }: { onAsk: (question: string, lang: string) => void }): ReactNode {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = query.trim();
    if (value.length === 0) {
      inputRef.current?.focus();
      return;
    }
    onAsk(value, "en");
  };

  return (
    <header className="hero" id="top">
      <div className="shell">
        <div className="hero__grid">
          <div className="hero__copy">
            <p className="hero__proto">Prototype · AUreka AI Discovery Challenge 2026</p>
            <h1>Answers about AU Bank, with the page they came from.</h1>
            <p className="hero__lead">
              Sahaj reads AU Bank&rsquo;s public website and answers in English, Hindi or Hinglish.
              Every figure is checked against the cited page before the answer appears. If the page
              does not cover it, you get a clear &ldquo;not found&rdquo; instead of a guess.
            </p>

            <form className="hero__ask" onSubmit={submit} role="search">
              <Search size={16} />
              <input
                ref={inputRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Ask about a product, fee or document"
                aria-label="Ask Sahaj a question"
              />
              <button type="submit" className="button button--primary">
                Ask
              </button>
            </form>

            <div className="hero__chips">
              <span>Try</span>
              {CHIPS.map((chip) => (
                <button type="button" key={chip} onClick={() => onAsk(chip, "en")}>
                  {chip}
                </button>
              ))}
            </div>

            <ul className="hero__safety">
              <li>
                <ShieldCheck size={12} /> No login
              </li>
              <li>
                <ShieldCheck size={12} /> No transactions
              </li>
              <li>
                <ShieldCheck size={12} /> Never asks for OTP, PIN or CVV
              </li>
            </ul>
          </div>

          <motion.div
            className="hero__demo"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
          >
            <AnswerPreview />
          </motion.div>
        </div>

        <div className="hero__spec">
          <div>
            <strong>19</strong>
            <span>public AU pages indexed</span>
          </div>
          <div>
            <strong>49</strong>
            <span>passages available to retrieval</span>
          </div>
          <div>
            <strong>3</strong>
            <span>answer languages, one index</span>
          </div>
          <div>
            <strong>100%</strong>
            <span>of answers carry a cited source</span>
          </div>
        </div>
      </div>
    </header>
  );
}

function AnswerPreview(): ReactNode {
  const citation = SCRIPT.citations[0];
  if (!citation) return null;

  return (
    <div className="answer-demo">
      <div className="answer-demo__top">
        <span>Savings account · answer</span>
        <span className="verdict verdict--answered">answered</span>
      </div>

      <div className="answer-demo__body">
        <p className="answer-demo__q">{SCRIPT.question}</p>
        <p className="answer-demo__a">{SCRIPT.answer}</p>

        <div className="answer-demo__facts">
          {SCRIPT.facts.map((fact) => (
            <div key={fact.id}>
              <small>{fact.label.split("·")[1]?.trim() ?? fact.label}</small>
              <strong>{fact.value}</strong>
            </div>
          ))}
        </div>

        <div className="answer-demo__sources">
          <a className="answer-demo__source" href={citation.url} target="_blank" rel="noreferrer">
            <FileText size={13} />
            <span>
              <strong>{citation.title.split("—")[0]}</strong>
              <small>au.bank.in / personal-banking / accounts</small>
            </span>
          </a>
        </div>
      </div>

      <div className="answer-demo__foot">
        <span>
          <BadgeCheck size={12} /> Source attached · numbers matched
        </span>
        <span>0.9 s</span>
      </div>
    </div>
  );
}
