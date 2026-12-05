import { useEffect, useState } from "react";
import type { FormEvent, ReactElement } from "react";
import type { HealthResponse, SearchResult, WidgetConfig } from "@sahaj/types";
import { getConfig, getHealth, search } from "./api";

interface GuardCheck {
  label: string;
  detail: string;
  status: "active" | "planned";
}

const GUARD_CHECKS: GuardCheck[] = [
  {
    label: "Input PII scrubbing",
    detail:
      "Card / Aadhaar / PAN / OTP / PIN / CVV / account / phone / email masked before storage.",
    status: "active",
  },
  {
    label: "Prompt-injection refusal",
    detail: "Instruction-override patterns are refused before retrieval or generation.",
    status: "active",
  },
  {
    label: "Citation required",
    detail: "No answer is surfaced without at least one grounded, allowlisted source.",
    status: "active",
  },
  {
    label: "Advice refusal",
    detail: "Personalised recommendations and guarantees are refused or rephrased to general info.",
    status: "active",
  },
  {
    label: "Secure-action handoff",
    detail: "Balance, transfer, block-card and other account actions go to the official channel.",
    status: "active",
  },
  {
    label: "Numeric verification",
    detail: "Every figure checked against the Fact Registry and cited span.",
    status: "planned",
  },
];

export function App(): ReactElement {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [config, setConfig] = useState<WidgetConfig | null>(null);
  const [query, setQuery] = useState("savings account fees");
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [searchError, setSearchError] = useState("");
  const [searching, setSearching] = useState(false);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    void refresh();
  }, []);

  async function refresh(): Promise<void> {
    const [healthResult, configResult] = await Promise.allSettled([getHealth(), getConfig()]);
    if (healthResult.status === "fulfilled") {
      setHealth(healthResult.value);
      setOffline(false);
    } else {
      setOffline(true);
    }
    if (configResult.status === "fulfilled") setConfig(configResult.value);
  }

  async function runSearch(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    setSearchError("");
    try {
      setResults(await search(query.trim()));
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : "Search failed");
      setResults([]);
    } finally {
      setSearching(false);
    }
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="mark">स</span>
          <div>
            <strong>Sahaj</strong>
            <span>Trust console</span>
          </div>
        </div>

        <nav>
          <a className="active" href="#overview">
            Overview
          </a>
          <a href="#retrieval">Retrieval</a>
          <a href="#guard">Guardrails</a>
          <a href="#eval">Evaluation</a>
        </nav>

        <div className="sidebar-foot">
          <span className="pill">Phase 1</span>
          <p>Mock provider · curated corpus. Bedrock/Gemini adapters are wired behind env.</p>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div>
            <h1>Overview</h1>
            <p>Trust-first assistant for AU Small Finance Bank public content.</p>
          </div>
          <button className="button" onClick={() => void refresh()}>
            Refresh
          </button>
        </header>

        {offline ? (
          <div className="banner warn">
            API is unreachable. Start it with <code>pnpm dev:api</code> and refresh.
          </div>
        ) : null}

        <section className="grid" id="overview">
          <article className="card">
            <h2>Service health</h2>
            <div className="stat-row">
              <span className={`status-dot ${health?.status === "ok" ? "ok" : "degraded"}`} />
              <strong>{health?.status ?? "unknown"}</strong>
              <span className="muted">index v{health?.indexVersion ?? "—"}</span>
            </div>
            <ul className="dep-list">
              <Dep name="Postgres + pgvector" value={health?.deps.db} />
              <Dep name="Redis" value={health?.deps.redis} />
              <Dep name="LLM provider" value={health?.deps.llm} />
            </ul>
          </article>

          <article className="card">
            <h2>Widget surface</h2>
            <dl className="kv">
              <div>
                <dt>Config version</dt>
                <dd>v{config?.version ?? "—"}</dd>
              </div>
              <div>
                <dt>Languages</dt>
                <dd>{config?.languages.join(" · ") ?? "—"}</dd>
              </div>
              <div>
                <dt>Placement</dt>
                <dd>{config?.placement.position ?? "—"}</dd>
              </div>
              <div>
                <dt>Voice input</dt>
                <dd>{config?.voice.input ? "enabled" : "off"}</dd>
              </div>
            </dl>
            <p className="muted small">
              The Shadow DOM widget consumes this exact payload from <code>/v1/widget/config</code>.
            </p>
          </article>

          <article className="card wide" id="retrieval">
            <h2>Retrieval playground</h2>
            <form className="search" onSubmit={(event) => void runSearch(event)}>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search official AU content…"
                aria-label="Search official AU content"
              />
              <button className="button primary" type="submit" disabled={searching}>
                {searching ? "Searching…" : "Search"}
              </button>
            </form>
            {searchError ? <p className="error-text">{searchError}</p> : null}
            {results ? (
              <ul className="results">
                {results.map((result) => (
                  <li key={result.url}>
                    <a href={result.url} target="_blank" rel="noreferrer">
                      {result.title}
                    </a>
                    <p>{result.snippet}</p>
                    <span className="muted small">
                      score {result.score.toFixed(2)} · {host(result.url)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">
                Phase 1 uses a curated corpus; Phase 2 swaps in Postgres FTS + pgvector behind the
                same response shape.
              </p>
            )}
          </article>

          <article className="card wide" id="guard">
            <h2>Guardrails</h2>
            <ul className="checklist">
              {GUARD_CHECKS.map((check) => (
                <li key={check.label}>
                  <span className={`check ${check.status}`} aria-hidden="true">
                    {check.status === "active" ? "✓" : "…"}
                  </span>
                  <div>
                    <strong>{check.label}</strong>
                    <p>{check.detail}</p>
                  </div>
                  <span className={`tag ${check.status}`}>{check.status}</span>
                </li>
              ))}
            </ul>
          </article>

          <article className="card wide" id="eval">
            <h2>Sahaj-Bench snapshot</h2>
            <div className="eval-grid">
              <Metric label="Verdict accuracy" value="target ≥ 0.92" />
              <Metric label="Citation precision" value="target ≥ 0.98" />
              <Metric label="Refusal correctness" value="target = 1.00" />
              <Metric label="p95 latency" value="target ≤ 3.0s" />
            </div>
            <p className="muted small">
              Run <code>pnpm --filter @sahaj/eval bench</code> to load the smoke set. Real scoring
              lands with the Phase 3 pipeline.
            </p>
          </article>
        </section>

        <footer className="foot">
          Sahaj · general information only · every claim needs a receipt
        </footer>
      </main>
    </div>
  );
}

function Dep({ name, value }: { name: string; value?: "ok" | "down" }): ReactElement {
  return (
    <li>
      <span>{name}</span>
      <span className={`tag ${value === "ok" ? "active" : "planned"}`}>{value ?? "—"}</span>
    </li>
  );
}

function Metric({ label, value }: { label: string; value: string }): ReactElement {
  return (
    <div className="metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function host(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}
