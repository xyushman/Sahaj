import type { ReactNode } from "react";
import { Copy, Inbox } from "lucide-react";
import { Link } from "../../lib/router";

export function PageHead({
  title,
  lead,
  actions,
  meta,
}: {
  title: string;
  lead?: string;
  actions?: ReactNode;
  meta?: ReactNode;
}): ReactNode {
  return (
    <div className="page-head">
      <div className="page-head__copy">
        <h1>{title}</h1>
        {lead ? <p>{lead}</p> : null}
        {meta ? <div className="page-head__meta">{meta}</div> : null}
      </div>
      {actions ? <div className="page-head__actions">{actions}</div> : null}
    </div>
  );
}

export function Card({
  title,
  subtitle,
  action,
  children,
  className = "",
  padded = true,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  padded?: boolean;
}): ReactNode {
  return (
    <section className={`pcard ${className}`}>
      {title || action ? (
        <header className="pcard__head">
          <div>
            {title ? <h2>{title}</h2> : null}
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          {action ? <div className="pcard__action">{action}</div> : null}
        </header>
      ) : null}
      <div className={padded ? "pcard__body" : "pcard__body pcard__body--flush"}>{children}</div>
    </section>
  );
}

export function Stat({
  label,
  value,
  hint,
  icon,
  tone = "default",
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  icon?: ReactNode;
  tone?: "default" | "good" | "warn" | "red";
}): ReactNode {
  return (
    <div className={`statcard statcard--${tone}`}>
      <div className="statcard__top">
        <span>{label}</span>
        {icon}
      </div>
      <strong>{value}</strong>
      {hint ? <small>{hint}</small> : null}
    </div>
  );
}

export function StatusPill({
  tone,
  children,
}: {
  tone: "good" | "warn" | "bad" | "neutral";
  children: ReactNode;
}): ReactNode {
  return (
    <span className={`status status--${tone}`}>
      <i />
      {children}
    </span>
  );
}

export function Empty({
  title,
  body,
  action,
  icon,
}: {
  title: string;
  body: string;
  action?: { label: string; to: string };
  icon?: ReactNode;
}): ReactNode {
  return (
    <div className="empty">
      <span className="empty__icon">{icon ?? <Inbox size={18} />}</span>
      <h2>{title}</h2>
      <p>{body}</p>
      {action ? (
        <Link className="button button--primary button--small" to={action.to}>
          {action.label}
        </Link>
      ) : null}
    </div>
  );
}

export function CopyButton({
  value,
  label = "Copy",
}: {
  value: string;
  label?: string;
}): ReactNode {
  return (
    <button
      type="button"
      className="copy-button"
      onClick={() => void navigator.clipboard?.writeText(value).catch(() => undefined)}
    >
      <Copy size={12} />
      {label}
    </button>
  );
}

export function formatCount(value: number): string {
  return new Intl.NumberFormat("en-IN").format(value);
}

export function formatPercent(value: number, digits = 1): string {
  return `${(value * 100).toFixed(digits)}%`;
}

export function formatDate(value: string): string {
  return new Date(value).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}
