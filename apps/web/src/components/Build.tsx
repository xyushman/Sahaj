import type { ReactNode } from "react";
import {
  ArrowRight,
  Boxes,
  Cpu,
  Database,
  FlaskConical,
  Gauge,
  Layers,
  Terminal,
} from "lucide-react";
import { Reveal, SectionHeading } from "./ui";

const STACK = [
  {
    icon: Layers,
    title: "Frontend",
    items: [
      "React 18 + Vite",
      "Typed SSE client",
      "Motion · restrained reveals",
      "Web Speech API voice input",
    ],
  },
  {
    icon: Cpu,
    title: "AI engineering",
    items: [
      "Hybrid BM25 + vector retrieval",
      "Citations and numeric verifier",
      "Language-aware routing",
      "Unsloth local model endpoint",
    ],
  },
  {
    icon: Database,
    title: "Backend",
    items: [
      "Fastify + typed Zod contracts",
      "SSE streaming",
      "Postgres + pgvector hybrid path",
      "In-process fallback for demos",
    ],
  },
  {
    icon: Gauge,
    title: "Operations",
    items: [
      "Rate limits per session/IP",
      "Prometheus metrics",
      "Admin console + source ledger",
      "Sahaj-Bench evaluation",
    ],
  },
];

const ENDPOINTS: Array<[string, string, string]> = [
  ["POST", "/v1/sessions", "session + signed token + published config"],
  ["POST", "/v1/chat", "SSE: meta → facts → tokens → citations → done"],
  ["GET", "/v1/search", "instant official-page search"],
  ["GET", "/v1/sources", "public source ledger"],
  ["GET", "/v1/health", "db · redis · llm · corpus version"],
  ["POST", "/v1/admin/eval/run", "Sahaj-Bench on the live pipeline"],
];

export function Build(): ReactNode {
  return (
    <section className="section build" id="build">
      <div className="shell">
        <SectionHeading
          index="04"
          kicker="Under the hood"
          title={
            <>
              A vertical slice that can <em>become the product.</em>
            </>
          }
          lead="Typed contracts, real streaming, deterministic safety and a local-model path. The same API serves the widget, the console and the evaluation harness."
        />

        <div className="stack-grid">
          {STACK.map((group, index) => {
            const Icon = group.icon;
            return (
              <Reveal delay={index * 0.05} key={group.title}>
                <article className="stack-card">
                  <div className="stack-card__top">
                    <Icon size={16} />
                    <span className="mono">0{index + 1}</span>
                  </div>
                  <h3>{group.title}</h3>
                  <ul>
                    {group.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </article>
              </Reveal>
            );
          })}
        </div>

        <div className="build__split">
          <Reveal className="terminal-card">
            <div className="terminal-card__bar">
              <span>
                <Terminal size={13} /> run it locally
              </span>
              <span className="mono">powershell</span>
            </div>
            <pre>
              <code>
                <span className="c-muted"># 1. install + run the whole slice</span>
                {"\n"}
                <span className="c-cmd">pnpm</span> install{"\n"}
                <span className="c-cmd">pnpm</span> dev{"\n"}
                {"\n"}
                <span className="c-muted"># 2. optional: local model via Unsloth</span>
                {"\n"}
                <span className="c-cmd">winget</span> install --id UnslothAI.Unsloth -e{"\n"}
                <span className="c-muted"># serve an OpenAI-compatible endpoint on :8888</span>
                {"\n"}
                <span className="c-muted"># .env → CHAT_PROVIDER=unsloth</span>
                {"\n"}
                {"\n"}
                <span className="c-muted"># 3. evaluate the pipeline</span>
                {"\n"}
                <span className="c-cmd">pnpm</span> bench{"\n"}
                <span className="c-cmd">pnpm</span> test
              </code>
            </pre>
            <div className="terminal-card__foot">
              <span>
                <FlaskConical size={12} /> Works with zero credentials: deterministic mock provider
                included.
              </span>
            </div>
          </Reveal>

          <Reveal delay={0.08} className="endpoint-card">
            <div className="endpoint-card__head">
              <Boxes size={15} />
              <h3>API surface</h3>
              <span className="mono">v1</span>
            </div>
            <ul>
              {ENDPOINTS.map(([method, path, detail]) => (
                <li key={path}>
                  <span className={`method method--${method.toLowerCase()}`}>{method}</span>
                  <span className="endpoint-card__path mono">{path}</span>
                  <small>{detail}</small>
                </li>
              ))}
            </ul>
            <p className="endpoint-card__note">
              Contracts live in <span className="mono">@sahaj/types</span> and are shared by the
              API, the widget and this site. Change the contract before changing code.
            </p>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
