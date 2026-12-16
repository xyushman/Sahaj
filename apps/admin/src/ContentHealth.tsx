import { FactReview } from "./FactReview";
import { useEffect, useState } from "react";
import { getCrawl, getCrawls, retryCrawl, startCrawl, type CrawlDetail } from "./api";

const labels: Record<string, string> = {
  duplicate: "Duplicate",
  redirect: "Redirect",
  not_in_sitemap: "Missing from sitemap",
  old_lastmod: "Old sitemap lastmod",
  past_effective_date: "Effective date passed",
  content_conflict: "Unresolved conflict",
  http_4xx: "HTTP client error",
  fetch_failed: "Fetch or extraction failed",
};

function when(value: string | null): string {
  return value ? new Date(value).toLocaleString() : "never";
}

export function ContentHealth({ onPublish }: { onPublish: () => void }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof getCrawls>> | null>(null);
  const [selected, setSelected] = useState("");
  const [detail, setDetail] = useState<CrawlDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const runId = selected || data?.runs[0]?.id || "";

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const result = await getCrawls();
        if (active) {
          setData(result);
          setError("");
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : String(cause));
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 5_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [refresh]);

  const status = data?.runs.find(({ id }) => id === runId)?.status;
  useEffect(() => {
    let active = true;
    setDetail(null);
    if (runId) {
      void getCrawl(runId)
        .then((result) => {
          if (active) setDetail(result);
        })
        .catch((cause: unknown) => {
          if (active) setError(String(cause));
        });
    }
    return () => {
      active = false;
    };
  }, [runId, status, refresh]);

  const published = data?.active?.runId;
  useEffect(() => {
    if (published) onPublish();
  }, [published, onPublish]);

  async function enqueue(retryId?: string) {
    setBusy(true);
    setError("");
    try {
      const next = retryId ? await retryCrawl(retryId) : await startCrawl();
      setSelected(next.runId);
      setRefresh((value) => value + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className="card" aria-labelledby="content-health-title">
        <div className="cardactions">
          <h2 id="content-health-title">Content Health</h2>
          <button
            className="solid solid--small"
            type="button"
            disabled={busy || !data}
            onClick={() => void enqueue()}
          >
            Start crawl
          </button>
        </div>
        <p className="lede">
          {data?.active?.runId
            ? `Index v${data.active.indexVersion} · ${data.active.pagesIndexed} indexed pages · ${data.active.chunksWritten} passages${data.active.source === "archive" ? ` · Imported from ${data.active.sourceLabel}` : ""}`
            : "The curated snapshot is active."}
        </p>
        {data && (
          <p className="lede">
            Scheduled refresh{" "}
            {data.schedule.enabled
              ? `every ${data.schedule.refreshHours} h`
              : "is off (CRAWL_SCHEDULE=off)"}
            {" · "}last success {when(data.schedule.lastSuccessAt)}
            {" · "}next due {when(data.schedule.nextDueAt)}
            {data.schedule.queuedRunId ? " · a crawl is queued" : ""}
          </p>
        )}
        {error && (
          <p className="notice notice--bad" role="alert">
            {error}
          </p>
        )}
        {data && data.runs.length === 0 && <p className="lede">No crawls have run yet.</p>}
        {data && data.stale.length > 0 && (
          <>
            <p className="lede">
              Standing Content Health findings on the active index: {data.stale.length}
            </p>
            <div className="tablewrap">
              <table>
                <thead>
                  <tr>
                    <th>Reason</th>
                    <th>Page</th>
                    <th>Detected</th>
                  </tr>
                </thead>
                <tbody>
                  {data.stale.map((finding) => (
                    <tr key={finding.id}>
                      <td>{labels[finding.reason] ?? finding.reason}</td>
                      <td>
                        {finding.title} — {finding.url}
                      </td>
                      <td>{when(finding.detectedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {data && data.runs.length > 0 && (
          <>
            <label>
              Crawl run{" "}
              <select value={runId} onChange={(event) => setSelected(event.target.value)}>
                {data.runs.map((run) => (
                  <option key={run.id} value={run.id}>
                    {new Date(run.createdAt).toLocaleString()} · {run.status} · {run.triggerType}
                  </option>
                ))}
              </select>
            </label>
            {detail && (
              <>
                <p className="lede">
                  {detail.status} ·{" "}
                  {detail.source === "archive" ? detail.sourceLabel : "Live crawl"} ·{" "}
                  {detail.pagesSeen} checked · {detail.pagesIndexed} indexed · {detail.pagesChanged}{" "}
                  changed · {detail.pagesUnchanged} unchanged · {detail.pagesDuplicate} duplicates ·{" "}
                  {detail.pagesFailed} failed
                </p>
                {detail.errorSummary && <p className="notice notice--bad">{detail.errorSummary}</p>}
                {detail.source === "live" && ["failed", "partial"].includes(detail.status) && (
                  <button
                    className="solid solid--small"
                    type="button"
                    disabled={busy}
                    onClick={() => void enqueue(detail.id)}
                  >
                    Retry crawl
                  </button>
                )}
                {detail.findingCounts.length > 0 && (
                  <p className="lede">
                    {detail.findingCounts
                      .map(({ kind, count }) => `${labels[kind] ?? kind} ${count}`)
                      .join(" · ")}
                  </p>
                )}
                {detail.findings.length > 0 && (
                  <div className="tablewrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Finding</th>
                          <th>URL</th>
                          <th>Details</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.findings.map((finding) => (
                          <tr key={`${finding.kind}:${finding.url}`}>
                            <td>{labels[finding.kind] ?? finding.kind}</td>
                            <td>{finding.url}</td>
                            <td>{finding.detail ?? "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </section>
      <FactReview activeId={data?.active?.runId ?? null} onReview={onPublish} />
    </>
  );
}
