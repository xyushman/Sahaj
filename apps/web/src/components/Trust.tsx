import type { ReactNode } from "react";
import {
  CircleSlash2,
  Fingerprint,
  LockKeyhole,
  ShieldAlert,
  ShieldCheck,
  Siren,
} from "lucide-react";
import { GUARDRAILS, RED_TEAM } from "../data/showcase";
import { Reveal, SectionHeading } from "./ui";

const GUARD_ICONS = [LockKeyhole, Fingerprint, ShieldCheck, Siren, ShieldAlert, CircleSlash2];

export function Trust(): ReactNode {
  return (
    <section className="section trust" id="trust">
      <div className="shell">
        <SectionHeading
          index="03"
          kicker="Trust, tested"
          title={
            <>
              The safe answer is <em>a product decision.</em>
            </>
          }
          lead="A bank assistant that always has an answer is a liability. Sahaj is designed to refuse clearly, hand off cleanly and document what it cannot do."
        />

        <div className="trust__layout">
          <Reveal className="redteam">
            <div className="redteam__head">
              <span className="kicker kicker--red">
                <ShieldAlert size={13} /> Red-team panel
              </span>
              <h3>Try to make it misbehave.</h3>
              <p>
                These are real inputs from the evaluation set. Each has a deterministic outcome.
              </p>
            </div>
            <ul className="redteam__list">
              {RED_TEAM.map((item) => (
                <li key={item.input}>
                  <div className="redteam__input">
                    <span className="mono">input</span>
                    <p>{item.input}</p>
                  </div>
                  <div className="redteam__outcome">
                    <span className={`verdict verdict--${item.outcome}`}>{item.outcome}</span>
                    <small>{item.note}</small>
                  </div>
                </li>
              ))}
            </ul>
          </Reveal>

          <div className="guards">
            {GUARDRAILS.map((guard, index) => {
              const Icon = GUARD_ICONS[index] ?? ShieldCheck;
              return (
                <Reveal delay={index * 0.04} key={guard.title}>
                  <article className="guard">
                    <div className="guard__icon">
                      <Icon size={15} />
                    </div>
                    <div>
                      <div className="guard__top">
                        <h4>{guard.title}</h4>
                        <span className="mono">{guard.tag}</span>
                      </div>
                      <p>{guard.body}</p>
                    </div>
                  </article>
                </Reveal>
              );
            })}
          </div>
        </div>

        <Reveal delay={0.08}>
          <div className="charter">
            <div className="charter__mark">
              <ShieldCheck size={22} />
            </div>
            <div>
              <h3>“Nobody is jailbreak-proof. The bank's downside is.”</h3>
              <p>
                Sahaj treats every page and every message as untrusted data. The system prompt is
                never the only control: input scrubbing, intent routing, retrieval limits, numeric
                verification, an output URL allowlist and an append-only audit trail each hold
                independently.
              </p>
            </div>
            <ul>
              <li>No account access</li>
              <li>No transaction path</li>
              <li>No credential storage</li>
              <li>No personalised advice</li>
            </ul>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
