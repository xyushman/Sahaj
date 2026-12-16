import { useEffect, type ReactNode } from "react";
import { RouterProvider, useRouter, Link } from "./lib/router";
import { WorkspaceProvider } from "./lib/workspace";
import { AppShell } from "./components/app/AppShell";
import { LandingPage } from "./pages/LandingPage";
import { OverviewPage } from "./pages/app/Overview";
import { AskPage } from "./pages/app/Ask";
import { KnowledgePage } from "./pages/app/Knowledge";
import { SourceDetailPage } from "./pages/app/SourceDetail";
import { EvaluationsPage } from "./pages/app/Evaluations";
import { InsightsPage } from "./pages/app/Insights";
import { DevelopersPage } from "./pages/app/Developers";
import { GuardrailsPage } from "./pages/app/Guardrails";

export default function App(): ReactNode {
  return (
    <RouterProvider>
      <WorkspaceProvider>
        <Routes />
      </WorkspaceProvider>
    </RouterProvider>
  );
}

function isLanding(path: string): boolean {
  return path === "/" || path === "" || path === "/widget" || path === "/widget/";
}

function Routes(): ReactNode {
  const { path } = useRouter();

  useEffect(() => {
    document.title = titleFor(path);
  }, [path]);

  if (isLanding(path)) {
    return <LandingPage />;
  }

  if (!path.startsWith("/app")) {
    return (
      <AppShell>
        <NotFound />
      </AppShell>
    );
  }

  return (
    <AppShell>
      <AppRoute path={path} />
    </AppShell>
  );
}

function AppRoute({ path }: { path: string }): ReactNode {
  if (path === "/app") return <OverviewPage />;
  if (path === "/app/ask") return <AskPage />;
  if (path === "/app/knowledge") return <KnowledgePage />;
  if (path.startsWith("/app/knowledge/")) return <SourceDetailPage />;
  if (path === "/app/evaluations") return <EvaluationsPage />;
  if (path === "/app/insights") return <InsightsPage />;
  if (path === "/app/developers") return <DevelopersPage />;
  if (path === "/app/guardrails") return <GuardrailsPage />;
  return <NotFound />;
}

function NotFound(): ReactNode {
  return (
    <div className="page">
      <div className="notfound">
        <strong>404</strong>
        <h1>This page does not exist</h1>
        <p>
          The workspace has an overview, a console, the knowledge base and the operations pages.
        </p>
        <Link className="button button--primary" to="/app">
          Back to overview
        </Link>
      </div>
    </div>
  );
}

function titleFor(path: string): string {
  if (isLanding(path)) return "Sahaj — answers about AU Bank, with sources";
  if (path === "/app") return "Overview — Sahaj";
  if (path === "/app/ask") return "Ask Sahaj — Sahaj";
  if (path === "/app/knowledge") return "Knowledge — Sahaj";
  if (path.startsWith("/app/knowledge/")) return "Source — Sahaj";
  if (path === "/app/evaluations") return "Evaluations — Sahaj";
  if (path === "/app/insights") return "Insights — Sahaj";
  if (path === "/app/developers") return "Developers — Sahaj";
  if (path === "/app/guardrails") return "Guardrails — Sahaj";
  return "Not found — Sahaj";
}
