import type { ReactNode } from "react";
import { ArrowUpRight, BarChart3, MessageSquareText, RefreshCw, Trash2 } from "lucide-react";
import { summarize, useWorkspace, verdictLabel } from "../../lib/workspace";
import { Card, Empty, PageHead, Stat, formatPercent } from "../../components/app/parts";

export function InsightsPage(): ReactNode {
  const { queries, clearQueries } = useWorkspace();
  const stats = summarize(queries);

  const verdicts = [
    { key: "answered", label: "Answered", count: stats.answered, tone: "good" },
    { key: "cannot_find", label: "Cannot find", count: stats.cannotFind, tone: "warn" },
    { key: "refused", label: "Refused", count: stats.refused, tone: "red" },
    { key: "handoff", label: "Handoff", count: stats.handoff, tone: "neutral" },
    { key: "search_only", label: "Search only", count: stats.searchOnly, tone: "warn" },
  ];
  const maxVerdict = Math.max(1, ...verdicts.map((item) => item.count));

  const languages = ["en", "hi", "hinglish"].map((code) => ({
    code,
    label: code === "hi" ? "हिंदी" : code === "en" ? "English" : "Hinglish",
    count: queries.filter((query) => query.lang === code).length,
  }));
  const maxLang = Math.max(1, ...languages.map((item) => item.count));

  return (
    <div className="page">
      <PageHead
        title="Insights"
        lead="What this workspace asked, how Sahaj answered and where it stopped. Stored in this browser only."
        actions={
          queries.length > 0 ? (
            <button
              type="button"
              className="button button--ghost button--small"
              onClick={() => {
                if (window.confirm("Clear every question stored in this browser?")) clearQueries();
              }}
            >
              <Trash2 size={13} /> Clear activity
            </button>
          ) : undefined
        }
        meta={
          <>
            <span>
              {stats.total} question{stats.total === 1 ? "" : "s"}
            </span>
            <span>{stats.languages} languages used</span>
            <span>Local to this browser</span>
          </>
        }
      />

      {queries.length === 0 ? (
        <>
          <Card>
            <Empty
              title="Nothing to chart yet"
              body="Insights are built from your own questions in this workspace. Ask one and the verdict, language and latency show up here."
              icon={<BarChart3 size={18} />}
              action={{ label: "Open Ask Sahaj", to: "/app/ask" }}
            />
          </Card>
          <div className="grid-3">
            <Card title="Verdicts, not guesses">
              <p className="card-copy">
                Every turn ends as answered, cannot-find, refused, handed off or search-only. A safe
                stop counts as a result, not a failure.
              </p>
            </Card>
            <Card title="Time from the stream">
              <p className="card-copy">
                Retrieval, generation and verification are timed by the API and reported with the
                final event. Nothing here is estimated.
              </p>
            </Card>
            <Card title="Language per turn">
              <p className="card-copy">
                Sahaj detects English, Hindi and Hinglish separately. The mix shows which phrasing
                people actually use.
              </p>
            </Card>
          </div>
        </>
      ) : (
        <>
          <div className="stat-grid">
            <Stat
              label="Questions"
              value={stats.total}
              hint={`Median ${stats.p50LatencyMs} ms end to end`}
              icon={<MessageSquareText size={15} />}
            />
            <Stat
              label="Answered with a citation"
              value={stats.answered === 0 ? "—" : formatPercent(stats.citedRate, 0)}
              hint={`${stats.answered} answered`}
              tone="good"
            />
            <Stat
              label="Stopped safely"
              value={stats.refused + stats.handoff + stats.cannotFind}
              hint="Refused, handed off or cannot-find"
            />
            <Stat
              label="Cost / answered turn"
              value={
                stats.costPerAnswerUsd === null
                  ? "—"
                  : stats.costPerAnswerUsd === 0
                    ? "$0.00"
                    : `$${stats.costPerAnswerUsd.toFixed(4)}`
              }
              hint="List price from tokens, not a bill"
            />
          </div>

          <div className="grid-2">
            <Card title="Verdict mix" subtitle="Every turn ends in a named outcome.">
              <div className="bars">
                {verdicts.map((item) => (
                  <div className="bar-row" key={item.key}>
                    <span className="bar-row__label">{item.label}</span>
                    <span className="bar-row__track">
                      <span
                        className={`bar-row__fill bar-row__fill--${item.tone}`}
                        style={{
                          width: `${item.count === 0 ? 0 : Math.round((item.count / maxVerdict) * 100)}%`,
                        }}
                      />
                    </span>
                    <strong>{item.count}</strong>
                  </div>
                ))}
              </div>
              <p className="inline-note">
                <RefreshCw size={12} /> A refusal or handoff is a passing outcome, not an error.
              </p>
            </Card>

            <Card title="Languages" subtitle="One index serves all three input languages.">
              <div className="bars">
                {languages.map((item) => (
                  <div className="bar-row" key={item.code}>
                    <span className="bar-row__label">{item.label}</span>
                    <span className="bar-row__track">
                      <span
                        className="bar-row__fill bar-row__fill--neutral"
                        style={{
                          width: `${item.count === 0 ? 0 : Math.round((item.count / maxLang) * 100)}%`,
                        }}
                      />
                    </span>
                    <strong>{item.count}</strong>
                  </div>
                ))}
              </div>
              <p className="inline-note">
                Hinglish is answered in Hinglish; Devanagari queries are expanded before retrieval.
              </p>
            </Card>
          </div>

          <Card title="Question log" subtitle="Newest first." padded={false}>
            <table className="dtable dtable--tight activity-table">
              <thead>
                <tr>
                  <th scope="col">Question</th>
                  <th scope="col">Verdict</th>
                  <th scope="col">Sources</th>
                  <th scope="col">Language</th>
                  <th scope="col">Time</th>
                  <th scope="col" />
                </tr>
              </thead>
              <tbody>
                {queries.map((query) => (
                  <tr key={query.id}>
                    <td className="dtable__q">{query.question}</td>
                    <td>
                      <span className={`verdict verdict--${query.verdict}`}>
                        {verdictLabel(query.verdict)}
                      </span>
                    </td>
                    <td className="dtable__num">{query.citations.length}</td>
                    <td>
                      {query.lang === "hi" ? "हिंदी" : query.lang === "en" ? "English" : "Hinglish"}
                    </td>
                    <td className="dtable__num">{query.latencyMs} ms</td>
                    <td className="dtable__end">
                      {query.citations[0] ? (
                        <a
                          className="icon-link"
                          href={query.citations[0].url}
                          target="_blank"
                          rel="noreferrer"
                          aria-label="Open cited page"
                        >
                          <ArrowUpRight size={15} />
                        </a>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}
    </div>
  );
}
