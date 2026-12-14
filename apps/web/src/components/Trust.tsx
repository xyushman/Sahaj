import type { ReactNode } from "react";
import { GUARDRAILS, RED_TEAM } from "../data/showcase";
import { Reveal, SectionHeading } from "./ui";

export function Trust(): ReactNode {
  return (
    <section className="section section--sub" id="trust">
      <div className="shell">
        <SectionHeading
          title="What it refuses"
          lead="A bank assistant that always has an answer is a liability. These inputs are part of the evaluation set, and each one has a fixed outcome."
        />

        <Reveal>
          <div className="guard-table-wrap">
            <table className="guard-table">
              <thead>
                <tr>
                  <th scope="col">Input</th>
                  <th scope="col">Verdict</th>
                  <th scope="col">What happens</th>
                </tr>
              </thead>
              <tbody>
                {RED_TEAM.map((item) => (
                  <tr key={item.input}>
                    <td>&ldquo;{item.input}&rdquo;</td>
                    <td>
                      <span className={`verdict verdict--${item.outcome}`}>{item.outcome}</span>
                    </td>
                    <td>{item.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Reveal>

        <div className="guards">
          {GUARDRAILS.map((guard, index) => (
            <Reveal delay={Math.min(index * 0.03, 0.15)} key={guard.title}>
              <article className="guard">
                <h3 className="guard__title">{guard.title}</h3>
                <p>{guard.body}</p>
              </article>
            </Reveal>
          ))}
        </div>

        <Reveal delay={0.05}>
          <div className="guard-note">
            <strong>&ldquo;Nobody is jailbreak-proof. The bank&rsquo;s downside is.&rdquo;</strong>
            <p>
              Every page and every message is treated as untrusted data. Input scrubbing, intent
              routing, retrieval limits, numeric verification, an output URL allowlist and an
              append-only audit trail each hold independently — the system prompt is never the only
              control.
            </p>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
