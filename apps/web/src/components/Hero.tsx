import { useEffect, useRef, useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { ArrowRight, BadgeCheck, FileText, LockKeyhole, ShieldCheck, Terminal } from "lucide-react";
import { DEMO_SCRIPTS, LANG_LABEL } from "../data/showcase";
import { CountUp } from "./ui";

export function Hero({
  onAsk,
  onOpenConsole,
}: {
  onAsk: (question: string, lang: string) => void;
  onOpenConsole: () => void;
}): ReactNode {
  return (
    <header className="hero" id="top">
      <div className="shell">
        <div className="hero__meta">
          <span>AU Small Finance Bank · public information</span>
          <span className="hero__meta-rule" aria-hidden="true" />
          <span className="mono">AUreka 2026 / Prototype v0.2</span>
        </div>

        <div className="hero__grid">
          <div className="hero__copy">
            <motion.span
              className="eyebrow"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6 }}
            >
              <span className="eyebrow__seal" aria-hidden="true">
                स
              </span>
              Sahaj — a trust-first search layer
            </motion.span>

            <motion.h1
              initial={{ opacity: 0, y: 22 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.8, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            >
              Ask AU anything.
              <br />
              <em>Get receipts.</em>
            </motion.h1>

            <motion.p
              className="hero__lead"
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.8, delay: 0.16 }}
            >
              Sahaj answers from AU Bank&rsquo;s public website — in English, Hindi and Hinglish —
              and shows the official page behind every claim. When the page does not hold the
              answer, it says so.
            </motion.p>

            <motion.div
              className="hero__actions"
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.8, delay: 0.24 }}
            >
              <button type="button" className="button button--primary" onClick={onOpenConsole}>
                Open the live console
                <Terminal size={15} />
              </button>
              <a className="button button--ghost" href="#how-it-works">
                See how it decides
                <ArrowRight size={15} />
              </a>
            </motion.div>

            <motion.ul
              className="hero__chips"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.8, delay: 0.34 }}
            >
              <li>
                <LockKeyhole size={12} /> No login
              </li>
              <li>
                <ShieldCheck size={12} /> No transactions
              </li>
              <li>
                <BadgeCheck size={12} /> No OTP/PIN/CVV
              </li>
            </motion.ul>

            <motion.dl
              className="hero__stats"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.8, delay: 0.42 }}
            >
              <div>
                <dt>Pages indexed</dt>
                <dd>
                  <CountUp to={19} />
                </dd>
              </div>
              <div>
                <dt>Answer languages</dt>
                <dd>
                  <CountUp to={3} />
                </dd>
              </div>
              <div>
                <dt>Numbers re-checked</dt>
                <dd>
                  <CountUp to={100} suffix="%" />
                </dd>
              </div>
            </motion.dl>
          </div>

          <motion.div
            className="hero__demo"
            initial={{ opacity: 0, y: 26 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            <HeroAnswerDemo onAsk={onAsk} />
          </motion.div>
        </div>

        <div className="hero__foot">
          <span>Public au.bank.in pages only</span>
          <span>Every claim carries its page</span>
          <span>Banking information, not advice</span>
          <span className="mono">sec. 00 — 04</span>
        </div>
      </div>
    </header>
  );
}

function HeroAnswerDemo({ onAsk }: { onAsk: (question: string, lang: string) => void }): ReactNode {
  const [active, setActive] = useState(0);
  const script = DEMO_SCRIPTS[active] ?? DEMO_SCRIPTS[0]!;
  const [typed, setTyped] = useState("");
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    setTyped("");
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      setTyped(script.answer);
      return;
    }

    let index = 0;
    timer.current = window.setInterval(() => {
      index += 3;
      setTyped(script.answer.slice(0, index));
      if (index >= script.answer.length) {
        window.clearInterval(timer.current);
      }
    }, 18);

    return () => window.clearInterval(timer.current);
    // Re-run only when the selected script changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [script.id]);

  return (
    <div className="demo-card">
      <div className="demo-card__top">
        <span className="demo-card__no">Specimen · answer receipt</span>
        <span className="demo-card__url">
          <LockKeyhole size={10} />
          au.bank.in
        </span>
        <span className="pill pill--live">
          <i /> Live
        </span>
      </div>

      <div className="demo-card__tabs" role="tablist" aria-label="Try a question">
        {DEMO_SCRIPTS.map((item, index) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={index === active}
            className={index === active ? "is-active" : undefined}
            onClick={() => setActive(index)}
          >
            {item.label}
            <span>{LANG_LABEL[item.lang]}</span>
          </button>
        ))}
      </div>

      <div className="demo-card__thread">
        <div className="bubble bubble--user">
          <span>{script.question}</span>
          <i>You</i>
        </div>

        <div className="bubble bubble--assistant">
          <div className="assistant-mark">
            <span className="assistant-mark__seal" aria-hidden="true">
              स
            </span>
            Sahaj
            <span className="pill pill--verified">
              <BadgeCheck size={10} /> Verified
            </span>
          </div>
          <p>
            {typed}
            {typed.length < script.answer.length ? <span className="caret" /> : null}
          </p>

          <div className="fact-row">
            {script.facts.map((fact) => (
              <span className="fact-chip" key={fact.id}>
                <small>{fact.label.split("·")[0]?.trim()}</small>
                <strong>{fact.value}</strong>
              </span>
            ))}
          </div>

          <div className="citation-row">
            {script.citations.map((citation, index) => (
              <a
                key={citation.id}
                href={citation.url}
                target="_blank"
                rel="noreferrer"
                className="citation"
              >
                <span className="citation__n">{index + 1}</span>
                <span>
                  <strong>{citation.title.split("—")[0]}</strong>
                  <small>{shortHost(citation.url)}</small>
                </span>
                <FileText size={12} />
              </a>
            ))}
          </div>

          <div className="verified-strip">
            <span>
              <BadgeCheck size={12} /> 1 citation · 100% numeric match
            </span>
            <span className="mono">{script.trace.generateMs}ms</span>
          </div>
        </div>
      </div>

      <button
        type="button"
        className="demo-card__cta"
        onClick={() => onAsk(script.question, script.lang)}
      >
        <span>
          Take this question to the console
          <small>No account needed</small>
        </span>
        <ArrowRight size={15} />
      </button>
    </div>
  );
}

function shortHost(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname.replace("www.", "")}${parsed.pathname.split("/").slice(0, 3).join("/")}`;
  } catch {
    return url;
  }
}
