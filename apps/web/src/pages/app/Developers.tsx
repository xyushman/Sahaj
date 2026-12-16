import type { ReactNode } from "react";
import { ArrowUpRight, BookOpen, Terminal } from "lucide-react";
import { ADMIN_URL, API_BASE, WIDGET_URL } from "../../lib/api";
import { Card, CopyButton, PageHead, StatusPill } from "../../components/app/parts";

const ENDPOINTS: Array<[string, string, string]> = [
  ["POST", "/v1/sessions", "Mint a session, signed token and published config"],
  ["POST", "/v1/chat", "SSE: meta → facts → tokens → citations → done"],
  ["GET", "/v1/search", "Instant search over indexed pages"],
  ["GET", "/v1/suggestions", "Prompt suggestions by language"],
  ["GET", "/v1/journeys", "Guided product journeys and their steps"],
  ["GET", "/v1/sources", "Source ledger with page metadata"],
  ["GET", "/v1/sources/:id", "Passages and typed facts for one page"],
  ["GET", "/v1/widget/config", "Published widget configuration"],
  ["GET", "/v1/health", "DB, Redis, model, corpus version"],
  ["POST", "/v1/feedback", "Thumbs and reason codes for a message"],
  ["GET", "/v1/metrics", "Prometheus counters for the API"],
];

const REPO = "https://github.com/xyushman/Sahaj";
const CONTRACT = `${REPO}/blob/main/.context/api-contract.md`;

export function DevelopersPage(): ReactNode {
  const base = API_BASE || (typeof window === "undefined" ? "" : window.location.origin);

  return (
    <div className="page">
      <PageHead
        title="Developers"
        lead="One typed API serves this workspace, the public site and the embeddable widget. Contracts live in a shared package, so the client cannot drift from the server."
        actions={
          <a
            className="button button--primary button--small"
            href={CONTRACT}
            target="_blank"
            rel="noreferrer"
          >
            <BookOpen size={13} /> Read the API contract <ArrowUpRight size={13} />
          </a>
        }
        meta={
          <>
            <StatusPill tone="neutral">v1</StatusPill>
            <span className="mono">{base}</span>
            <CopyButton value={base} label="Copy base" />
          </>
        }
      />

      <div className="grid-2 grid-2--dev">
        <Card
          title="Endpoints"
          subtitle="The public routes the product is built on."
          padded={false}
        >
          <ul className="endpoint-list">
            {ENDPOINTS.map(([method, path, detail]) => (
              <li key={path}>
                <span className={`method method--${method.toLowerCase()}`}>{method}</span>
                <code>{path}</code>
                <small>{detail}</small>
              </li>
            ))}
          </ul>
        </Card>

        <div className="stack">
          <div className="terminal-card">
            <div className="terminal-card__bar">
              <span>
                <Terminal size={13} /> quickstart
              </span>
              <span className="mono">bash</span>
            </div>
            <pre>
              <code>
                <span className="c-muted"># 1. a session</span>
                {"\n"}
                <span className="c-cmd">curl</span> -s -X POST {base}/v1/sessions {"\n"}
                <span className="c-cmd"> -H</span> &quot;content-type: application/json&quot; {"\n"}
                <span className="c-cmd"> -d</span> &apos;{"{"}&quot;lang&quot;:&quot;auto&quot;{"}"}
                &apos;
                {"\n\n"}
                <span className="c-muted"># 2. a grounded answer</span>
                {"\n"}
                <span className="c-cmd">curl</span> -N -X POST {base}/v1/chat {"\n"}
                <span className="c-cmd"> -H</span> &quot;x-sahaj-key: dev-site-key&quot; {"\n"}
                <span className="c-cmd"> -H</span> &quot;x-session-token: $TOKEN&quot; {"\n"}
                <span className="c-cmd"> -d</span> &apos;{"{"}&quot;message&quot;:&quot;Minimum
                balance?&quot;{"}"}&apos;
                {"\n\n"}
                <span className="c-muted"># 3. verify locally</span>
                {"\n"}
                <span className="c-cmd">pnpm</span> test{"\n"}
                <span className="c-cmd">pnpm</span> bench
              </code>
            </pre>
          </div>

          <Card title="Stream contract" subtitle="Events arrive in this order.">
            <ol className="stream-list">
              <li>
                <code>meta</code>
                <span>Message id, detected language, intent, index version.</span>
              </li>
              <li>
                <code>status</code>
                <span>Retrieving, then verifying.</span>
              </li>
              <li>
                <code>token</code>
                <span>Incremental answer text.</span>
              </li>
              <li>
                <code>facts</code>
                <span>Typed figures from the registry.</span>
              </li>
              <li>
                <code>citations</code>
                <span>Source ids, URLs and snippets.</span>
              </li>
              <li>
                <code>done</code>
                <span>Verdict, confidence, labels, stage timings.</span>
              </li>
            </ol>
          </Card>
        </div>
      </div>

      <div className="grid-3">
        <Card title="Fail closed">
          <p className="card-copy">
            No citations, no answer. A failed numeric check drops the sentence. If nothing survives,
            the turn becomes a cannot-find instead of a shorter guess.
          </p>
        </Card>
        <Card title="Live surfaces">
          <p className="card-copy">
            Dev runs the widget and console as separate servers; production serves the console at{" "}
            <span className="mono">/console/</span> and the widget browser redirect at{" "}
            <span className="mono">/widget/</span> using the same landing UI as this page. The
            embeddable component itself ships at <span className="mono">/sahaj-widget.js</span>.
          </p>
          <div className="card-links">
            <a className="text-link" href={WIDGET_URL} target="_blank" rel="noreferrer">
              Widget playground <ArrowUpRight size={12} />
            </a>
            <a className="text-link" href={ADMIN_URL} target="_blank" rel="noreferrer">
              Operations console <ArrowUpRight size={12} />
            </a>
          </div>
        </Card>
        <Card title="Keys">
          <p className="card-copy">
            The demo site uses <span className="mono">dev-site-key</span>. Admin operations need{" "}
            <span className="mono">x-admin-token</span>. Rotate both before any real deployment.
          </p>
        </Card>
      </div>
    </div>
  );
}
