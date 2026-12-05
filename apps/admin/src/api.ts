import type { HealthResponse, SearchResult, WidgetConfig } from "@sahaj/types";

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { accept: "application/json", ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    throw new Error(`${init?.method ?? "GET"} ${path} failed (HTTP ${res.status})`);
  }
  return (await res.json()) as T;
}

export function getHealth(): Promise<HealthResponse> {
  return fetchJson<HealthResponse>("/v1/health");
}

export function getConfig(): Promise<WidgetConfig> {
  return fetchJson<WidgetConfig>("/v1/widget/config");
}

export async function search(query: string): Promise<SearchResult[]> {
  const params = new URLSearchParams({ q: query, limit: "5" });
  const data = await fetchJson<{ results: SearchResult[] }>(`/v1/search?${params.toString()}`);
  return data.results;
}
