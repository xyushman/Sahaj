import type { ReactNode } from "react";
import { FlaskConical, Terminal } from "lucide-react";
import { Reveal, SectionHeading } from "./ui";

const STACK = [
  {
    title: "Frontend",
    items: [
      "React 18 + Vite",
      "Typed SSE client",
      "Web Speech API voice input",
      "Motion, limited to entry fades",
    ],
  },
  {
    title: "Retrieval",
    items: [
      "BM25 + hashing-vector cosine",
      "Reciprocal rank fusion",
      "Devanagari and Hinglish expansion",
      "Postgres FTS + pgvector path",
    ],
  },
  {
    title: "Generation",
    items: [
      "Grounded prompt over retrieved passages",
      "Typed fact registry",
      "Gemini or local Unsloth endpoint",
      "Deterministic mock for zero-key demos",
    ],
  },
  {
    title: "Verification",
    items: [
      "Citation existence check",
      "Numeric fidelity against sources",
      "Output URL allowlist",
      "Append-only audit trail",
    ],
  },
];

const ENDPOINTS: Array<[string, string, string]> = [
  ["POST", "/v1/sessions", "session, signed token and published config"],
  ["POST", "/v1/chat", "SSE: meta → facts → tokens → citations → done"],
  ["GET", "/v1/search", "instant search over official pages"],
  ["GET", "/v1/sources", "public source ledger"],
  ["GET", "/v1/health", "db, redis, model and corpus version"],
  ["POST", "/v1/admin/eval/run", "Sahaj-Bench against the live pipeline"],
];

export function Build(): ReactNode {
  return (
    <section className="section" id="build">
      <div className="shell">
        <SectionHeading
          title="The build"
          lead="Typed contracts, a real SSE stream, deterministic safety and a local-model path. One API serves the console, the widget and the evaluation harness."
        />

        <div className="build__grid">
          <div className="stack-list">
            {STACK.map((group) => (
              <div className="stack-row" key={group.title}>
                <h3>{group.title}</h3>
                <ul>
                  {group.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          <Reveal>
            <div className="terminal-card">
              <div className="terminal-card__bar">
                <span>
                  <Terminal size={13} /> run it locally
                </span>
                <span className="mono">powershell</span>
              </div>
              <pre>
                <code>
                  <span className="c-muted"># install and run the whole slice</span>
                  {"\n"}
                  <span className="c-cmd">pnpm</span> install{"\n"}
                  <span className="c-cmd">pnpm</span> dev{"\n"}
                  {"\n"}
                  <span className="c-muted"># optional: local model via Unsloth</span>
                  {"\n"}
                  <span className="c-cmd">winget</span> install --id UnslothAI.Unsloth -e{"\n"}
                  <span className="c-muted"># serve an OpenAI-compatible endpoint on :8888</span>
                  {"\n"}
                  <span className="c-muted"># .env → CHAT_PROVIDER=unsloth</span>
                  {"\n"}
                  {"\n"}
                  <span className="c-muted"># evaluate the pipeline</span>
                  {"\n"}
                  <span className="c-cmd">pnpm</span> bench{"\n"}
                  <span className="c-cmd">pnpm</span> test
                </code>
              </pre>
              <div className="terminal-card__foot">
                <span>
                  <FlaskConical size={12} /> Works with zero credentials: a deterministic mock
                  provider is included.
                </span>
              </div>
            </div>
          </Reveal>
        </div>

        <ul className="endpoints">
          {ENDPOINTS.map(([method, path, detail]) => (
            <li key={path}>
              <span className={`method method--${method.toLowerCase()}`}>{method}</span>
              <code>{path}</code>
              <small>{detail}</small>
            </li>
          ))}
        </ul>
        <p className="build__note">
          Contracts live in <span className="mono">@sahaj/types</span> and are shared by the API,
          the widget and this site.
        </p>
      </div>
    </section>
  );
}
