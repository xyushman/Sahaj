import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { HealthResponse } from "@sahaj/types";
import { getHealth } from "./api";

export interface WorkspaceQuery {
  id: string;
  question: string;
  lang: string;
  verdict: string;
  citations: Array<{ title: string; url: string; pageType: string }>;
  facts: Array<{ label: string; value: string }>;
  latencyMs: number;
  /** List-price cost of the model call; null when the model is unpriced. */
  costUsd?: number | null;
  at: string;
  source: "site" | "app";
  mode: "live" | "demo";
}

export interface WorkspaceStats {
  total: number;
  answered: number;
  cannotFind: number;
  refused: number;
  handoff: number;
  searchOnly: number;
  citedRate: number;
  p50LatencyMs: number;
  languages: number;
  costUsd: number;
  costPerAnswerUsd: number | null;
}

interface WorkspaceValue {
  queries: WorkspaceQuery[];
  addQuery: (query: WorkspaceQuery) => void;
  clearQueries: () => void;
  health: HealthResponse | null;
  healthError: boolean;
}

const STORAGE_KEY = "sahaj.workspace.v1";
const WorkspaceContext = createContext<WorkspaceValue | null>(null);

function loadQueries(): WorkspaceQuery[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is WorkspaceQuery => {
        return (
          typeof item === "object" &&
          item !== null &&
          typeof (item as WorkspaceQuery).id === "string" &&
          typeof (item as WorkspaceQuery).question === "string"
        );
      })
      .slice(0, 80);
  } catch {
    return [];
  }
}

export function WorkspaceProvider({ children }: { children: ReactNode }): ReactNode {
  const [queries, setQueries] = useState<WorkspaceQuery[]>(loadQueries);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState(false);

  useEffect(() => {
    let alive = true;

    const poll = async () => {
      try {
        const next = await getHealth();
        if (!alive) return;
        setHealth(next);
        setHealthError(false);
      } catch {
        if (!alive) return;
        setHealth(null);
        setHealthError(true);
      }
    };

    void poll();
    const timer = window.setInterval(() => void poll(), 60_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  const addQuery = useCallback((query: WorkspaceQuery) => {
    setQueries((current) => {
      const next = [query, ...current.filter((item) => item.id !== query.id)].slice(0, 80);
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Storage can be full or blocked; the session still works.
      }
      return next;
    });
  }, []);

  const clearQueries = useCallback(() => {
    setQueries([]);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage failures.
    }
  }, []);

  const value = useMemo(
    () => ({ queries, addQuery, clearQueries, health, healthError }),
    [addQuery, clearQueries, health, healthError, queries],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceValue {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return value;
}

export function summarize(queries: WorkspaceQuery[]): WorkspaceStats {
  const total = queries.length;
  const count = (verdict: string) => queries.filter((query) => query.verdict === verdict).length;
  const answered = count("answered");
  const cited = queries.filter(
    (query) => query.verdict === "answered" && query.citations.length > 0,
  ).length;
  const latencies = queries
    .map((query) => query.latencyMs)
    .filter((value) => Number.isFinite(value) && value > 0)
    .sort((a, b) => a - b);
  const middle = Math.floor(latencies.length / 2);
  const p50 =
    latencies.length === 0
      ? 0
      : latencies.length % 2 === 1
        ? (latencies[middle] ?? 0)
        : Math.round(((latencies[middle - 1] ?? 0) + (latencies[middle] ?? 0)) / 2);
  const languages = new Set(queries.map((query) => query.lang)).size;
  const priced = queries.filter(
    (query): query is WorkspaceQuery & { costUsd: number } =>
      typeof query.costUsd === "number" && Number.isFinite(query.costUsd),
  );
  const costUsd = priced.reduce((sum, query) => sum + query.costUsd, 0);
  const pricedAnswers = priced.filter((query) => query.verdict === "answered").length;

  return {
    total,
    answered,
    cannotFind: count("cannot_find"),
    refused: count("refused"),
    handoff: count("handoff"),
    searchOnly: count("search_only"),
    citedRate: answered > 0 ? cited / answered : 0,
    p50LatencyMs: p50,
    languages,
    costUsd,
    costPerAnswerUsd: pricedAnswers > 0 ? costUsd / pricedAnswers : null,
  };
}

export function verdictLabel(verdict: string): string {
  if (verdict === "cannot_find") return "Cannot find";
  if (verdict === "handoff") return "Handoff";
  if (verdict === "refused") return "Refused";
  if (verdict === "search_only") return "Search only";
  if (verdict === "answered") return "Answered";
  return "Error";
}
