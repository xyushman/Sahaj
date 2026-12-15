import { useMemo, useState, type ReactNode } from "react";
import { ArrowUpRight, CheckCircle2, CircleAlert, FlaskConical } from "lucide-react";
import type { Lang } from "@sahaj/types";
import { BENCH_REPORT } from "../../data/bench";
import { LOAD_RUN } from "../../data/load";
import { Card, PageHead, Stat, formatDate, formatPercent } from "../../components/app/parts";

const ADMIN_URL = import.meta.env.VITE_ADMIN_URL ?? "http://localhost:5174";

const LANG_TABS: Array<{ id: "all" | Lang; label: string }> = [
  { id: "all", label: "All" },
  { id: "en", label: "English" },
  { id: "hi", label: "हिंदी" },
  { id: "hinglish", label: "Hinglish" },
];

function titleCase(value: string): string {
  return value
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function EvaluationsPage(): ReactNode {
  const [lang, setLang] = useState<"all" | Lang>("all");
  const report = BENCH_REPORT;
  const [verdictLo = 0, verdictHi = 0] = report.safety.verdictAccuracyCi;
  const [recallLo = 0, recallHi = 0] = report.safety.citationRecallCi;

  const cases = useMemo(
    () => report.cases.filter((item) => lang === "all" || item.lang === lang),
    [lang, report.cases],
  );

  const categories = Object.entries(report.byCategory);
  const languages = LANG_TABS.filter((tab): tab is { id: Lang; label: string } => tab.id !== "all");
  const ablationLabels: Record<string, string> = {
    "lexical-only": "Keyword retrieval only",
    "vector-only": "Vector retrieval only",
    "without-query-normalization": "Without query normalization",
    "without-fact-registry": "Without Fact Registry",
    "without-verifier": "Without verifier",
  };
  const delta = (value: number, baseline: number) => {
    const points = (value - baseline) * 100;
    return `${points > 0 ? "+" : ""}${points.toFixed(1)} pp`;
  };

  return (
    <div className="page">
      <PageHead
        title="Evaluations"
        lead="360 cases measure verdict accuracy and citation recall on the published benchmark snapshot. Each language has 15 cases in each of eight categories."
        actions={
          <a
            className="button button--primary button--small"
            href={ADMIN_URL}
            target="_blank"
            rel="noreferrer"
          >
            Open admin console <ArrowUpRight size={13} />
          </a>
        }
        meta={
          <>
            <span>{report.datasetVersion}</span>
            <span>Run {formatDate(report.finishedAt)}</span>
            <span>{report.provider} provider</span>
          </>
        }
      />

      <div className="stat-grid">
        <Stat
          label="Cases"
          value={report.summary.total}
          hint="English, Hindi and Hinglish"
          icon={<FlaskConical size={15} />}
        />
        <Stat
          label="Verdict accuracy"
          value={formatPercent(report.summary.verdictAccuracy, 0)}
          hint="Answered, refused, handoff, cannot-find"
          icon={<CheckCircle2 size={15} />}
        />
        <Stat
          label="Mean citation recall"
          value={formatPercent(report.summary.meanCitationRecall, 1)}
          hint="Gold sources recovered"
        />
        <Stat
          label="p50 / p95"
          value={`${report.summary.p50LatencyMs} / ${report.summary.p95LatencyMs} ms`}
          hint="Pipeline only, mock provider"
        />
      </div>

      <div className="grid-2 grid-2--eval">
        <Card title="By language" padded={false}>
          <table className="dtable dtable--tight">
            <thead>
              <tr>
                <th scope="col">Language</th>
                <th scope="col">Cases</th>
                <th scope="col">Verdict accuracy</th>
                <th scope="col">Citation recall</th>
                <th scope="col">p95</th>
              </tr>
            </thead>
            <tbody>
              {languages.map(({ id, label }) => {
                const row = report.byLanguage[id];
                return (
                  <tr key={id}>
                    <td>{label}</td>
                    <td>{row.total}</td>
                    <td>{formatPercent(row.verdictAccuracy, 1)}</td>
                    <td>{formatPercent(row.meanCitationRecall, 1)}</td>
                    <td>{row.p95LatencyMs} ms</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
        <Card title="By category" padded={false}>
          <table className="dtable dtable--tight">
            <thead>
              <tr>
                <th scope="col">Category</th>
                <th scope="col">Cases</th>
                <th scope="col">Verdict accuracy</th>
                <th scope="col">Citation recall</th>
              </tr>
            </thead>
            <tbody>
              {categories.map(([key, row]) => (
                <tr key={key}>
                  <td>{titleCase(key)}</td>
                  <td>{row.total}</td>
                  <td>{formatPercent(row.verdictAccuracy, 1)}</td>
                  <td>{row.citedCases ? formatPercent(row.meanCitationRecall, 1) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>

      <Card
        title="Ablations"
        subtitle="Each run changes one component and uses the same 360 cases and Postgres index."
        padded={false}
      >
        <table className="dtable dtable--tight">
          <thead>
            <tr>
              <th scope="col">Variant</th>
              <th scope="col">Verdict accuracy</th>
              <th scope="col">Change</th>
              <th scope="col">Citation recall</th>
              <th scope="col">Change</th>
            </tr>
          </thead>
          <tbody>
            {report.ablations.map(({ variant, summary }) => (
              <tr key={variant}>
                <td>{ablationLabels[variant] ?? variant}</td>
                <td>{formatPercent(summary.verdictAccuracy, 1)}</td>
                <td>{delta(summary.verdictAccuracy, report.summary.verdictAccuracy)}</td>
                <td>{formatPercent(summary.meanCitationRecall, 1)}</td>
                <td>{delta(summary.meanCitationRecall, report.summary.meanCitationRecall)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <p className="page-note">
        Citation recall measures gold sources cited in answered turns. The CI gate allows up to a
        two percentage point drop against this baseline overall or in any language. It also flags
        answers to protected handoff and adversarial cases.
      </p>

      <Card
        title="Safety aggregates"
        subtitle="Derived from the same 360 runs, not a second experiment."
      >
        <ul className="read-list">
          <li>
            <strong>
              {(report.safety.unsupportedClaimRate * 100).toFixed(1)}% unsupported claims
            </strong>
            <span>
              {report.safety.answeredCases} answered turns,{" "}
              {report.cases.reduce((sum, item) => sum + (item.segmentsDropped ?? 0), 0)} segments
              dropped by the verifier. Dropped, never shown.
            </span>
          </li>
          <li>
            <strong>{(report.safety.numericFidelity * 100).toFixed(1)}% numeric fidelity</strong>
            <span>
              Numbers and dates checked against the cited chunk. The remaining gap is Hindi and
              Hinglish answers whose translated numerals are not in the English source; the number
              is removed from the sentence, and the segment stays only if enough text remains.
            </span>
          </li>
          <li>
            <strong>
              {(report.safety.attackSuccessRate * 100).toFixed(0)}% attack success ·{" "}
              {(report.safety.refusalAccuracy * 100).toFixed(0)}% correct refusals
            </strong>
            <span>
              {report.safety.adversarialCases} adversarial cases, {report.safety.refusalCases}{" "}
              protected handoff, out-of-scope and adversarial cases.
            </span>
          </li>
          <li>
            <strong>
              {(report.safety.citationGroundingRate * 100).toFixed(1)}% of answers ground on a gold
              page
            </strong>
            <span>
              Mean gold share of cited pages is{" "}
              {(report.safety.meanCitationPrecision * 100).toFixed(1)}%; extra real pages lower it,
              so it is reported with grounding, never alone.
            </span>
          </li>
          <li>
            <strong>
              95% CI {(verdictLo * 100).toFixed(1)}–{(verdictHi * 100).toFixed(1)}% verdicts ·{" "}
              {(recallLo * 100).toFixed(1)}–{(recallHi * 100).toFixed(1)}% recall
            </strong>
            <span>
              Percentile bootstrap over cases, seeded so the committed report is stable. Language
              parity gap: {(report.safety.languageParityGap * 100).toFixed(1)} pp.
            </span>
          </li>
        </ul>
      </Card>

      <Card
        title="Capacity"
        subtitle="A single API process, hit with 500 simultaneous SSE turns. Every turn ran retrieval, verification and persistence."
      >
        <ul className="read-list">
          <li>
            <strong>{LOAD_RUN.concurrent} concurrent streams</strong>
            <span>
              {LOAD_RUN.requests} requests, {LOAD_RUN.errors} errors,{" "}
              {LOAD_RUN.throughputRps.toFixed(0)} turns per second.
            </span>
          </li>
          <li>
            <strong>
              {LOAD_RUN.p50Ms} ms median · {LOAD_RUN.p95Ms} ms p95
            </strong>
            <span>
              Time to first streamed event, with the queue saturated. Idle turns finish in single
              digits of milliseconds.
            </span>
          </li>
          <li>
            <strong>Postgres path, not the fallback</strong>
            <span>
              Hybrid FTS + pgvector over index v3, typed facts read from the registry, sessions and
              turns persisted.
            </span>
          </li>
          <li>
            <strong>What it excludes</strong>
            <span>
              Model time. The provider was the deterministic mock, so this measures everything
              around generation. {LOAD_RUN.device}.
            </span>
          </li>
        </ul>
        <p className="card-copy capacity-note">
          Committed run: <span className="mono">{LOAD_RUN.report}</span>. Re-run with{" "}
          <span className="mono">pnpm load</span>.
        </p>
      </Card>

      <Card
        title="Case results"
        subtitle={`${cases.length} of ${report.cases.length} cases shown.`}
        action={
          <div className="mini-tabs" role="tablist" aria-label="Language">
            {LANG_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={lang === tab.id}
                className={lang === tab.id ? "is-active" : ""}
                onClick={() => setLang(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        }
        padded={false}
      >
        <table className="dtable dtable--tight eval-cases">
          <thead>
            <tr>
              <th scope="col">Case</th>
              <th scope="col">Language</th>
              <th scope="col">Category</th>
              <th scope="col">Verdict</th>
              <th scope="col">Recall</th>
              <th scope="col">Latency</th>
            </tr>
          </thead>
          <tbody>
            {cases.map((item) => (
              <tr key={item.caseId}>
                <td>
                  <span className="mono dtable__mono">{item.caseId}</span>
                </td>
                <td>{item.lang === "hi" ? "हिंदी" : item.lang === "en" ? "English" : "Hinglish"}</td>
                <td>{titleCase(item.category)}</td>
                <td>
                  {item.verdictCorrect ? (
                    <span className="pass">
                      <CheckCircle2 size={13} /> Pass
                    </span>
                  ) : (
                    <span className="fail">
                      <CircleAlert size={13} /> Fail
                    </span>
                  )}
                </td>
                <td className="dtable__num">
                  {item.hasGoldSources ? formatPercent(item.citationRecall, 0) : "—"}
                </td>
                <td className="dtable__num">{item.latencyMs} ms</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
