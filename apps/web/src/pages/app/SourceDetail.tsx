import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowUpRight, BadgeCheck, ExternalLink, MessageSquareText } from "lucide-react";
import type { SourceFact } from "../../lib/api";
import { getSource } from "../../lib/api";
import { Link, useRouter } from "../../lib/router";
import { FALLBACK_SOURCES, questionForPage } from "../../data/showcase";
import { Card, PageHead, StatusPill, formatDate } from "../../components/app/parts";

interface Detail {
  id: string;
  title: string;
  url: string;
  pageType: "html" | "pdf";
  section: string;
  lastVerified: string;
  summary: string;
  chunks: Array<{ id: string; heading: string; anchor: string; text: string }>;
  facts: SourceFact[];
}

export function SourceDetailPage(): ReactNode {
  const { path } = useRouter();
  const id = path.split("/").filter(Boolean).pop() ?? "";
  const fallback = FALLBACK_SOURCES.find((page) => page.id === id);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setDetail(null);
    setOffline(false);
    setLoading(true);

    void getSource(id)
      .then((response) => {
        if (alive) setDetail(response);
      })
      .catch(() => {
        if (!alive || !fallback) return;
        setOffline(true);
        setDetail({
          id: fallback.id,
          title: fallback.title,
          url: fallback.url,
          pageType: fallback.pageType,
          section: fallback.section,
          lastVerified: fallback.lastVerified,
          summary: fallback.summary,
          chunks: [],
          facts: [],
        });
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [fallback, id]);

  if (!detail) {
    return (
      <div className="page">
        <p className="page-note">
          {loading ? "Loading page…" : `No page with id “${id}” is in the corpus.`}
        </p>
        <Link className="text-link" to="/app/knowledge">
          <ArrowLeft size={12} /> Back to knowledge
        </Link>
      </div>
    );
  }

  const question = questionForPage({ id: detail.id, title: detail.title });

  return (
    <div className="page">
      <Link className="back-link" to="/app/knowledge">
        <ArrowLeft size={13} /> Knowledge
      </Link>

      <PageHead
        title={detail.title.split("—")[0]?.trim() ?? detail.title}
        lead={detail.summary}
        actions={
          <>
            <Link
              className="button button--ghost button--small"
              to={`/app/ask?q=${encodeURIComponent(question)}`}
            >
              <MessageSquareText size={13} /> Ask about this page
            </Link>
            <a
              className="button button--primary button--small"
              href={detail.url}
              target="_blank"
              rel="noreferrer"
            >
              Open on au.bank.in <ArrowUpRight size={13} />
            </a>
          </>
        }
        meta={
          <>
            <StatusPill tone="good">Indexed</StatusPill>
            <span>{detail.section}</span>
            <span>{detail.pageType.toUpperCase()}</span>
            <span>{detail.chunks.length} passages</span>
            <span>Verified {formatDate(detail.lastVerified)}</span>
          </>
        }
      />

      {offline ? (
        <p className="inline-note inline-note--warn">
          The API is unreachable, so passage text is unavailable. The page metadata is from the
          bundled snapshot.
        </p>
      ) : null}

      <div className="grid-2 grid-2--detail">
        <Card
          title="Indexed passages"
          subtitle="Exactly the text retrieval can return for this page."
          padded={false}
        >
          {detail.chunks.length === 0 ? (
            <div className="empty empty--inline">
              <h3>No passage text</h3>
              <p>Passages load from the API. The metadata above still reflects the corpus.</p>
            </div>
          ) : (
            <ol className="passages">
              {detail.chunks.map((chunk, index) => (
                <li key={chunk.id}>
                  <div className="passages__head">
                    <span className="passages__n">{String(index + 1).padStart(2, "0")}</span>
                    <strong>{chunk.heading}</strong>
                    <span className="mono">#{chunk.anchor}</span>
                  </div>
                  <p>{chunk.text}</p>
                </li>
              ))}
            </ol>
          )}
        </Card>

        <div className="stack">
          <Card
            title="Facts on this page"
            subtitle="Numbers the verifier is allowed to accept."
            padded={false}
          >
            {detail.facts.length === 0 ? (
              <p className="card-empty">No typed facts are attached to this page.</p>
            ) : (
              <table className="ftable">
                <thead>
                  <tr>
                    <th scope="col">Attribute</th>
                    <th scope="col">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.facts.map((fact) => (
                    <tr key={fact.id}>
                      <td>
                        {fact.attribute}
                        {fact.qualifier ? <small>{fact.qualifier}</small> : null}
                      </td>
                      <td>
                        <strong>{fact.value}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>

          <Card title="Source record">
            <dl className="record">
              <div>
                <dt>URL</dt>
                <dd>
                  <a href={detail.url} target="_blank" rel="noreferrer">
                    {detail.url.replace("https://www.au.bank.in", "au.bank.in")}
                    <ExternalLink size={11} />
                  </a>
                </dd>
              </div>
              <div>
                <dt>Last verified</dt>
                <dd>{formatDate(detail.lastVerified)}</dd>
              </div>
              <div>
                <dt>Retrieval scope</dt>
                <dd>This page only</dd>
              </div>
              <div>
                <dt>Citation policy</dt>
                <dd>
                  <BadgeCheck size={12} /> Required
                </dd>
              </div>
            </dl>
          </Card>
        </div>
      </div>
    </div>
  );
}
