import { useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Code2,
  FlaskConical,
  Library,
  Menu,
  MessageSquareText,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { ADMIN_URL } from "../../lib/api";
import { Link, useRouter } from "../../lib/router";
import { useWorkspace } from "../../lib/workspace";
import { LogoMark } from "../Logo";

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  badge?: string;
}

const WORKSPACE: NavItem[] = [
  { to: "/app", label: "Overview", icon: BarChart3 },
  { to: "/app/ask", label: "Ask Sahaj", icon: MessageSquareText },
  { to: "/app/knowledge", label: "Knowledge", icon: Library },
];

const OPERATIONS: NavItem[] = [
  { to: "/app/evaluations", label: "Evaluations", icon: FlaskConical },
  { to: "/app/insights", label: "Insights", icon: BookOpen },
  { to: "/app/developers", label: "Developers", icon: Code2 },
];

const SETTINGS: NavItem[] = [{ to: "/app/guardrails", label: "Guardrails", icon: ShieldCheck }];

const ALL = [...WORKSPACE, ...OPERATIONS, ...SETTINGS];

export function AppShell({ children }: { children: ReactNode }): ReactNode {
  const { path, navigate } = useRouter();
  const { health, healthError } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const current = ALL.filter(
    (item) => path === item.to || (item.to !== "/app" && path.startsWith(`${item.to}/`)),
  ).sort((a, b) => b.to.length - a.to.length)[0];
  const section = current?.label ?? "Overview";

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = search.trim();
    navigate(value ? `/app/knowledge?q=${encodeURIComponent(value)}` : "/app/knowledge");
    setSearch("");
  };

  const apiTone = healthError
    ? "bad"
    : health
      ? health.status === "ok"
        ? "good"
        : "warn"
      : "neutral";
  const apiLabel = healthError
    ? "API offline"
    : health
      ? health.status === "ok"
        ? "Operational"
        : "Degraded"
      : "Checking";
  const corpus = health?.corpus;

  return (
    <div className="app">
      <a className="skip-link" href="#app-content">
        Skip to content
      </a>
      <aside className={`app-sidebar ${open ? "is-open" : ""}`}>
        <div className="app-sidebar__head">
          <Link to="/app" className="app-sidebar__brand" onClick={() => setOpen(false)}>
            <LogoMark size={29} />
            <span>
              <strong>Sahaj</strong>
              <small>for AU Bank</small>
            </span>
          </Link>
          <button
            type="button"
            className="app-sidebar__close"
            aria-label="Close navigation"
            onClick={() => setOpen(false)}
          >
            <X size={16} />
          </button>
        </div>

        <div className="workspace-switch">
          <span className="workspace-switch__avatar">AU</span>
          <span className="workspace-switch__text">
            <strong>AU Bank</strong>
            <small>Public knowledge</small>
          </span>
        </div>

        <nav className="app-nav" aria-label="Workspace">
          <p className="app-nav__label">Workspace</p>
          {WORKSPACE.map((item) => (
            <NavLink item={item} key={item.to} path={path} onClick={() => setOpen(false)} />
          ))}

          <p className="app-nav__label">Operations</p>
          {OPERATIONS.map((item) => (
            <NavLink item={item} key={item.to} path={path} onClick={() => setOpen(false)} />
          ))}

          <p className="app-nav__label">Settings</p>
          {SETTINGS.map((item) => (
            <NavLink item={item} key={item.to} path={path} onClick={() => setOpen(false)} />
          ))}
        </nav>

        <div className="app-sidebar__foot">
          <div className="service-row">
            <span className={`service-dot service-dot--${apiTone}`} />
            <span>API</span>
            <strong>{apiLabel}</strong>
          </div>
          <div className="service-row service-row--quiet">
            <span>Corpus</span>
            <strong>{corpus ? `${corpus.pages} pages` : "19 pages"}</strong>
          </div>
          <Link className="app-sidebar__site" to="/">
            Public site <ArrowUpRight size={12} />
          </Link>
          <a
            className="app-sidebar__site"
            href={ADMIN_URL}
            target="_blank"
            rel="noreferrer"
          >
            Operations console <ArrowUpRight size={12} />
          </a>
        </div>
      </aside>

      {open ? (
        <button
          type="button"
          className="app-scrim"
          aria-label="Close navigation"
          onClick={() => setOpen(false)}
        />
      ) : null}

      <div className="app-main">
        <header className="app-topbar">
          <button
            type="button"
            className="app-topbar__menu"
            aria-label="Open navigation"
            onClick={() => setOpen(true)}
          >
            <Menu size={18} />
          </button>

          <div className="app-crumbs" aria-label="Breadcrumb">
            <span>Sahaj</span>
            <i>/</i>
            <strong>{section}</strong>
          </div>

          <form className="app-search" role="search" onSubmit={submit}>
            <Search size={14} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search the knowledge base"
              aria-label="Search the knowledge base"
            />
            <kbd>↵</kbd>
          </form>

          <span className="env-pill">Demo data</span>

          <details className="user-menu">
            <summary>
              <span className="user-menu__avatar">SA</span>
              <span className="visually-hidden">Workspace menu</span>
            </summary>
            <div className="user-menu__panel">
              <strong>Sahaj workspace</strong>
              <small>Demo, no sign-in</small>
              <Link to="/app/developers">API &amp; endpoints</Link>
              <Link to="/app/guardrails">Safety model</Link>
              <Link to="/">
                Public site <ArrowUpRight size={11} />
              </Link>
            </div>
          </details>
        </header>

        <main className="app-content" id="app-content" tabIndex={-1}>{children}</main>
      </div>
    </div>
  );
}

function NavLink({
  item,
  path,
  onClick,
}: {
  item: NavItem;
  path: string;
  onClick: () => void;
}): ReactNode {
  const active = path === item.to || (item.to !== "/app" && path.startsWith(`${item.to}/`));
  const Icon = item.icon;

  return (
    <Link
      to={item.to}
      className={`app-nav__link ${active ? "is-active" : ""}`}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
    >
      <Icon size={16} />
      <span>{item.label}</span>
      {item.badge ? <em>{item.badge}</em> : null}
    </Link>
  );
}
