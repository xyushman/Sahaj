import { useMemo, useState, type ReactNode } from "react";
import { ArrowUpRight, CheckCircle2, CircleAlert, FlaskConical } from "lucide-react";
import type { Lang } from "@sahaj/types";
import { BENCH_REPORT, type BenchCase } from "../../data/bench";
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

  const cases = useMemo(
    () => report.cases.filter((item) => lang === "all" || item.lang === lang),
    [lang, report.cases],
  );

  const categories = useMemo(() => {
    const map = new Map<string, BenchCase[]>();
    for (const item of report.cases) {
      const list = map.get(item.category) ?? [];
      list.push(item);
      map.set(item.category, list);
    }
    return [...map.entries()]
      .map(([name, items]) => {
        const verdicts = items.filter((item) => item.verdictCorrect).length;
        const recall = items.reduce((sum, item) => sum + item.citationRecall, 0) / items.length;
        const latencies = items.map((item) => item.latencyMs).sort((a, b) => a - b);
        return {
          name,
          count: items.length,
          verdicts,
          recall,
          p50: latencies[Math.floor(latencies.length / 2)] ?? 0,
        };
      })
      .sort((a, b) => b.count - a.count);
  }, [report.cases]);

  return (
    <div className="page">
      <PageHead
        title="Evaluations"
        lead="Sahaj-Bench runs the same pipeline the product uses: a case passes when the verdict matches the expected outcome and every citation exists in the retrieved set."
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
            <span>Run {formatDate(report.ranAt)}</span>
            <span>Provider: {report.provider}</span>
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
          tone="good"
          icon={<CheckCircle2 size={15} />}
        />
        <Stat
          label="Mean citation recall"
          value={formatPercent(report.summary.meanCitationRecall, 1)}
          hint="Gold sources recovered"
          tone="good"
        />
        <Stat
          label="p50 / p95"
          value={`${report.summary.p50LatencyMs} / ${report.summary.p95LatencyMs} ms`}
          hint="Pipeline only, mock provider"
        />
      </div>

      <div className="grid-2 grid-2--eval">
        <Card title="By category" subtitle="Where the suite applies pressure." padded={false}>
          <table className="dtable dtable--tight">
            <thead>
              <tr>
                <th scope="col">Category</th>
                <th scope="col">Cases</th>
                <th scope="col">Verdicts</th>
                <th scope="col">Recall</th>
                <th scope="col">p50</th>
              </tr>
            </thead>
            <tbody>
              {categories.map((category) => (
                <tr key={category.name}>
                  <td>{titleCase(category.name)}</td>
                  <td className="dtable__num">{category.count}</td>
                  <td className="dtable__num">
                    {category.verdicts}/{category.count}
                  </td>
                  <td className="dtable__num">{formatPercent(category.recall, 0)}</td>
                  <td className="dtable__num">{category.p50} ms</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card title="How to read this" subtitle="A note on what the numbers do and do not cover.">
          <ul className="read-list">
            <li>
              <strong>Verdict accuracy</strong>
              <span>
                The expected outcome is fixed per case: an answer, a refusal, a handoff, or an
                honest cannot-find. A confident wrong answer fails.
              </span>
            </li>
            <li>
              <strong>Citation recall</strong>
              <span>
                Whether the gold source appears in the retrieved set. 97.9% means one complex
                comparison recovered only half its sources.
              </span>
            </li>
            <li>
              <strong>Latency</strong>
              <span>
                These runs use the deterministic mock provider. A hosted or local model adds its own
                time; the p50 here measures retrieval and verification overhead only.
              </span>
            </li>
            <li>
              <strong>Not covered</strong>
              <span>
                Human ratings of tone, readability or helpfulness. Those remain a manual review, not
                an automated score.
              </span>
            </li>
          </ul>
          <p className="inline-note inline-note--warn">
            <CircleAlert size={13} /> The committed report is a snapshot. Re-run{" "}
            <span className="mono">pnpm bench</span> to produce a fresh one.
          </p>
        </Card>
      </div>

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
                <td className="dtable__num">{formatPercent(item.citationRecall, 0)}</td>
                <td className="dtable__num">{item.latencyMs} ms</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
