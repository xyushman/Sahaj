import type { ReactNode } from "react";
import { ArrowDown, BadgeCheck, CircleSlash2, FileWarning, Quote, ScanSearch } from "lucide-react";
import { PIPELINE } from "../data/showcase";
import { Reveal, SectionHeading } from "./ui";
import SpotlightCard from "./reactbits/SpotlightCard";

export function HowItWorks(): ReactNode {
  return (
    <section className="section how" id="how-it-works">
      <div className="shell">
        <SectionHeading
          kicker="The trust core"
          title={
            <>
              Grounded is a <em>mechanism</em>, not a promise.
            </>
          }
          lead="A language model is allowed to propose. It is not allowed to publish. Every answer passes a deterministic verifier before a single word reaches the customer."
        />

        <div className="how__grid">
          <div className="how__sticky">
            <Reveal>
              <SpotlightCard
                className="verifier-card"
                spotlightColor="rgba(15, 143, 102, 0.17)"
                intensity={0.8}
                borderGlow={0.6}
                theme="light"
              >
                <span className="kicker kicker--green">
                  <ScanSearch size={13} /> The citation verifier
                </span>
                <h3>
                  One bad number.
                  <br />
                  <span>One deleted sentence.</span>
                </h3>
                <div className="verifier-demo">
                  <div className="verifier-demo__head">
                    <span>Model draft</span>
                    <span className="pill pill--muted">untrusted</span>
                  </div>
                  <p className="verifier-demo__draft">
                    The digital account has <mark className="bad">8.00% interest</mark> and a{" "}
                    <mark>zero-balance</mark> requirement.
                  </p>
                  <ArrowDown size={14} className="verifier-demo__arrow" />
                  <div className="verifier-demo__head">
                    <span>After verification</span>
                    <span className="pill pill--verified">
                      <BadgeCheck size={11} /> grounded
                    </span>
                  </div>
                  <p className="verifier-demo__final">
                    The digital account has a <mark>zero-balance</mark> requirement.
                  </p>
                  <div className="verifier-demo__log">
                    <span>
                      <CircleSlash2 size={11} /> 8.00% — not in cited chunk
                    </span>
                    <span>
                      <BadgeCheck size={11} /> ₹0 — matches Fact Registry
                    </span>
                  </div>
                </div>
                <p className="verifier-card__foot">
                  The model never sees the customer's trust. It sees chunks and typed facts, and the
                  verifier sees everything else.
                </p>
              </SpotlightCard>
            </Reveal>

            <Reveal delay={0.08}>
              <div className="how__negative">
                <h4>What Sahaj cannot do</h4>
                <ul>
                  <li>
                    <FileWarning size={13} /> Invent a rate, fee or date
                  </li>
                  <li>
                    <FileWarning size={13} /> Surface a link outside au.bank.in
                  </li>
                  <li>
                    <FileWarning size={13} /> Perform a transaction or read an account
                  </li>
                  <li>
                    <FileWarning size={13} /> Accept an OTP, PIN, CVV or card number
                  </li>
                </ul>
              </div>
            </Reveal>
          </div>

          <ol className="pipeline">
            {PIPELINE.map((step, index) => (
              <Reveal delay={index * 0.04} key={step.id}>
                <li className="pipeline__step">
                  <div className="pipeline__marker">
                    <span>{String(index + 1).padStart(2, "0")}</span>
                    <i />
                  </div>
                  <div className="pipeline__content">
                    <span className="pipeline__kicker">{step.kicker}</span>
                    <h3>{step.title}</h3>
                    <p>{step.body}</p>
                    <div className="pipeline__stat">
                      <span>{step.stat}</span>
                      {index === 2 ? <Quote size={13} /> : <BadgeCheck size={13} />}
                    </div>
                  </div>
                </li>
              </Reveal>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
