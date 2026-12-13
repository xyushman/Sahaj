import type { ReactNode } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  CircleAlert,
  Database,
  MessageSquareText,
  ShieldCheck,
  Sparkles,
  Timer,
} from "lucide-react";
import { Link } from "../../lib/router";
import { summarize, useWorkspace, verdictLabel } from "../../lib/workspace";
import { BENCH_REPORT } from "../../data/bench";
import {
  Card,
  PageHead,
  Stat,
  StatusPill,
  formatDate,
  formatPercent,
} from "../../components/app/parts";
import { FALLBACK_SOURCES, SUGGESTIONS } from "../../data/showcase";

export function OverviewPage(): ReactNode {
  const { health, healthError, queries } = useWorkspace();
  const stats = summarize(queries);
  const recent = queries.slice(0, 6);

  const apiTone = healthError
    ? "bad"
    : health
      ? health.status === "ok"
        ? "good"
        : "warn"
      : "neutral";
  const apiLabel = healthError
    ? "Offline"
    : health
      ? health.status === "ok"
        ? "Operational"
        : "Degraded — fallback index"
      : "Checking";

  return (
    <div className="page">
      <PageHead
        title="Workspace overview"
        lead="Sahaj answers questions about AU Bank from a curated public snapshot, and shows the page behind every claim."
        actions={
          <>
            <Link className="button button--ghost button--small" to="/app/knowledge">
              Browse knowledge
            </Link>
            <Link className="button button--primary button--small" to="/app/ask">
              Ask a question
              <ArrowRight size={13} />
            </Link>
          </>
        }
        meta={
          <>
            <StatusPill tone="neutral">Demo workspace</StatusPill>
            <span>Corpus {health?.corpus?.version ?? "2026.12.10-demo.1"}</span>
            <span>{health?.corpus?.pages ?? FALLBACK_SOURCES.length} pages</span>
            <span>{health?.corpus?.chunks ?? 49} passages</span>
          </>
        }
      />

      <div className="stat-grid">
        <Stat
          label="Questions asked"
          value={stats.total}
          hint={stats.total === 0 ? "Ask one to populate the workspace" : "Stored in this browser"}
          icon={<MessageSquareText size={15} />}
        />
        <Stat
          label="Answered with a citation"
          value={stats.answered === 0 ? "—" : formatPercent(stats.citedRate, 0)}
          hint={`${stats.answered} answered of ${stats.total}`}
          tone="good"
          icon={<BadgeCheck size={15} />}
        />
        <Stat
          label="Refused or handed off"
          value={stats.refused + stats.handoff}
          hint={`${stats.refused} refused · ${stats.handoff} handoff`}
          icon={<ShieldCheck size={15} />}
        />
        <Stat
          label="Median answer time"
          value={stats.total === 0 ? "—" : `${stats.p50LatencyMs} ms`}
          hint="Retrieval, generation and verification"
          icon={<Timer size={15} />}
        />
      </div>

      <div className="grid-2 grid-2--wide">
        <Card
          title="Recent questions"
          subtitle="Live turns from the console on this browser."
          action={
            <Link className="text-link" to="/app/insights">
              All questions <ArrowUpRight size={12} />
            </Link>
          }
          padded={false}
        >
          {recent.length === 0 ? (
            <div className="empty empty--inline">
              <span className="empty__icon">
                <Sparkles size={18} />
              </span>
              <h3>No questions yet</h3>
              <p>
                Ask in English, Hindi or Hinglish. The answer and its citation will show up here.
              </p>
              <div className="suggested-list">
                {(SUGGESTIONS.en ?? []).slice(0, 3).map((question) => (
                  <Link
                    key={question}
                    className="suggested-q"
                    to={`/app/ask?q=${encodeURIComponent(question)}`}
                  >
                    <span>{question}</span>
                    <ArrowUpRight size={13} />
                  </Link>
                ))}
              </div>
              <Link className="text-link" to="/app/ask">
                Or open the console <ArrowUpRight size={12} />
              </Link>
            </div>
          ) : (
            <table className="qtable">
              <thead>
                <tr>
                  <th scope="col">Question</th>
                  <th scope="col">Verdict</th>
                  <th scope="col">Source</th>
                  <th scope="col">Time</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((query) => (
                  <tr key={query.id}>
                    <td>
                      <span className="qtable__q">{query.question}</span>
                      <small>{query.lang.toUpperCase()}</small>
                    </td>
                    <td>
                      <span className={`verdict verdict--${query.verdict}`}>
                        {verdictLabel(query.verdict)}
                      </span>
                    </td>
                    <td>
                      {query.citations.length > 0 ? (
                        <a
                          className="qtable__source"
                          href={query.citations[0]!.url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {query.citations[0]!.title.split("—")[0]}
                        </a>
                      ) : (
                        <span className="qtable__none">—</span>
                      )}
                    </td>
                    <td className="qtable__time">{query.latencyMs} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <div className="stack">
          <Card title="System status" subtitle="Read live from the API health endpoint.">
            <ul className="status-list">
              <li>
                <span>Chat API</span>
                <StatusPill tone={apiTone === "bad" ? "bad" : apiTone === "warn" ? "warn" : "good"}>
                  {apiLabel}
                </StatusPill>
              </li>
              <li>
                <span>Provider</span>
                <strong>{health?.provider ?? "—"}</strong>
              </li>
              <li>
                <span>Postgres</span>
                <strong>{health?.deps.db ?? "—"}</strong>
              </li>
              <li>
                <span>Redis</span>
                <strong>{health?.deps.redis ?? "—"}</strong>
              </li>
              <li>
                <span>Index version</span>
                <strong>{health?.indexVersion ?? "—"}</strong>
              </li>
            </ul>
            {health && health.deps.db !== "ok" ? (
              <p className="inline-note inline-note--warn">
                <CircleAlert size={13} /> Running on the in-process index. Retrieval, verification
                and citations still execute; only durable storage is unavailable.
              </p>
            ) : null}
          </Card>

          <Card
            title="Latest evaluation"
            subtitle={`${BENCH_REPORT.summary.total} cases · ${formatDate(BENCH_REPORT.finishedAt)}`}
            action={
              <Link className="text-link" to="/app/evaluations">
                Report <ArrowUpRight size={12} />
              </Link>
            }
          >
            <div className="mini-metrics">
              <div>
                <strong>{formatPercent(BENCH_REPORT.summary.verdictAccuracy, 0)}</strong>
                <span>Verdict accuracy</span>
              </div>
              <div>
                <strong>{formatPercent(BENCH_REPORT.summary.meanCitationRecall, 1)}</strong>
                <span>Citation recall</span>
              </div>
              <div>
                <strong>{BENCH_REPORT.summary.p50LatencyMs} ms</strong>
                <span>p50 latency</span>
              </div>
            </div>
            <p className="inline-note">
              <Database size={13} /> Recorded against the {BENCH_REPORT.provider} provider. Latency
              measures the pipeline, not a hosted model.
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}
