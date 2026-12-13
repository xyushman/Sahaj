import type { ReactNode } from "react";
import { ArrowUpRight, FilterX, Headset, ShieldCheck } from "lucide-react";
import { GUARDRAILS, RED_TEAM } from "../../data/showcase";
import { verdictLabel } from "../../lib/workspace";
import { Card, PageHead, Stat, StatusPill } from "../../components/app/parts";
import { Link } from "../../lib/router";

export function GuardrailsPage(): ReactNode {
  return (
    <div className="page">
      <PageHead
        title="Guardrails"
        lead="A bank assistant that always has an answer is a liability. These are the fixed outcomes behind the product, not aspirational copy."
        actions={
          <Link className="button button--ghost button--small" to="/app/evaluations">
            See them tested <ArrowUpRight size={13} />
          </Link>
        }
        meta={
          <>
            <StatusPill tone="good">Enforced in code</StatusPill>
            <span>Independent controls</span>
            <span>Append-only audit</span>
          </>
        }
      />

      <div className="stat-grid stat-grid--three">
        <Stat
          label="Advice"
          value="Refused"
          hint="No personalised financial advice, ever"
          icon={<ShieldCheck size={15} />}
        />
        <Stat
          label="Account actions"
          value="Handed off"
          hint="Official AU channels only"
          icon={<Headset size={15} />}
        />
        <Stat
          label="Unsupported claims"
          value="Removed"
          hint="Sentence dropped before the answer ships"
          icon={<FilterX size={15} />}
        />
      </div>

      <Card
        title="Refusal matrix"
        subtitle="Inputs from the evaluation set and the outcome each one receives."
        padded={false}
      >
        <table className="dtable dtable--matrix">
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
                  <span className={`verdict verdict--${item.outcome}`}>
                    {verdictLabel(item.outcome)}
                  </span>
                </td>
                <td>{item.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <div className="grid-2 grid-2--guards">
        {GUARDRAILS.map((guard) => (
          <Card key={guard.title} title={guard.title}>
            <p className="card-copy">{guard.body}</p>
          </Card>
        ))}
      </div>

      <Card title="The honest limit" subtitle="What this design does not claim.">
        <div className="limit-grid">
          <p>
            Nobody is jailbreak-proof. The bank&rsquo;s downside is. Every page and every message is
            treated as untrusted data, so a prompt injection cannot become an instruction.
          </p>
          <p>
            Input scrubbing, intent routing, retrieval limits, numeric verification, a URL allowlist
            and an audit trail each hold independently. The system prompt is never the only control.
          </p>
          <p>
            The corpus is a curated public snapshot with illustrative figures. The product label
            says so, and every citation links to au.bank.in for the live value.
          </p>
        </div>
      </Card>
    </div>
  );
}
