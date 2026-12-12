import type { ReactNode } from "react";
import { ShieldCheck } from "lucide-react";
import { PIPELINE } from "../data/showcase";
import { Reveal, SectionHeading } from "./ui";

export function HowItWorks(): ReactNode {
  return (
    <section className="section" id="how-it-works">
      <div className="shell">
        <SectionHeading
          title="How an answer is checked"
          lead="The model proposes text. A deterministic verifier decides what survives. Nothing reaches the customer until every citation and every number matches the retrieved page."
        />

        <div className="how__grid">
          <ol className="how__steps">
            {PIPELINE.map((step, index) => (
              <Reveal as="li" className="how__step" delay={index * 0.03} key={step.id}>
                <span className="how__n">{String(index + 1).padStart(2, "0")}</span>
                <div>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                </div>
              </Reveal>
            ))}
          </ol>

          <div className="how__aside">
            <Reveal>
              <div className="verifier-card">
                <div className="verifier-card__head">
                  <span>Verifier output</span>
                  <span>balance question</span>
                </div>
                <div className="verifier-card__log">
                  <div className="log__line">
                    <span className="log__tag">retrieved</span>
                    <span className="log__val">3 passages · top score 0.94</span>
                  </div>
                  <div className="log__line">
                    <span className="log__tag">draft</span>
                    <span className="log__val">
                      The digital account pays <b className="is-bad">8.00%</b> a year.
                    </span>
                  </div>
                  <div className="log__line">
                    <span className="log__tag">dropped</span>
                    <span className="log__val is-bad">8.00% — not in the cited passage</span>
                  </div>
                  <div className="log__line">
                    <span className="log__tag">kept</span>
                    <span className="log__val is-good">zero balance — matches fact registry</span>
                  </div>
                  <div className="log__line">
                    <span className="log__tag">result</span>
                    <span className="log__val">answered · 100% cited · 100% numeric</span>
                  </div>
                </div>
                <div className="verifier-card__foot">
                  Dropped sentences are written to the audit log. A draft with nothing left becomes
                  a cannot-find, not a shorter guess.
                </div>
              </div>
            </Reveal>

            <p className="how__note">
              <ShieldCheck size={13} />
              No account access · no transaction path · no personalised advice.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
