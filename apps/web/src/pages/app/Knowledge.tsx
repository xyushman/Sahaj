import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowUpRight, FileText, Search } from "lucide-react";
import { Link, useRouter } from "../../lib/router";
import { getSources } from "../../lib/api";
import { FALLBACK_SOURCES, type SourcePage } from "../../data/showcase";
import { Card, PageHead, formatDate } from "../../components/app/parts";

type Row = SourcePage;

export function KnowledgePage(): ReactNode {
  const { search } = useRouter();
  const [query, setQuery] = useState(() => new URLSearchParams(search).get("q") ?? "");
  const [pages, setPages] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [section, setSection] = useState("All");
  const [source, setSource] = useState<"snapshot" | "live" | "archive">("snapshot");
  const [pageIndex, setPageIndex] = useState(0);

  useEffect(() => {
    setQuery(new URLSearchParams(search).get("q") ?? "");
  }, [search]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    void getSources()
      .then((response) => {
        if (!alive) return;
        setPages(response.pages);
        setSource(response.mode === "crawl" ? (response.source ?? "live") : "snapshot");
        setOffline(false);
      })
      .catch(() => {
        if (!alive) return;
        setPages(FALLBACK_SOURCES);
        setOffline(true);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, []);

  const sections = useMemo(
    () => ["All", ...Array.from(new Set(pages.map((page) => page.section)))],
    [pages],
  );

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return pages.filter((page) => {
      if (section !== "All" && page.section !== section) return false;
      if (!needle) return true;
      return `${page.title} ${page.summary} ${page.section} ${page.url}`
        .toLowerCase()
        .includes(needle);
    });
  }, [pages, query, section]);

  useEffect(() => setPageIndex(0), [query, section]);
  const maxPage = Math.max(0, Math.ceil(rows.length / 50) - 1);
  const currentPage = Math.min(pageIndex, maxPage);
  const displayed = rows.slice(currentPage * 50, currentPage * 50 + 50);

  const totalChunks = pages.reduce((sum, page) => sum + page.chunks, 0);

  return (
    <div className="page">
      <PageHead
        title="Knowledge"
        lead="The pages Sahaj is allowed to quote. Retrieval, citations and facts are all scoped to this list."
        actions={
          <div className="knowledge-search">
            <Search size={14} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filter pages"
              aria-label="Filter pages"
            />
          </div>
        }
        meta={
          <>
            <span>{pages.length} pages</span>
            <span>{offline ? "Metadata snapshot" : `${totalChunks} passages`}</span>
            <span>
              {source === "archive"
                ? "Imported archive"
                : source === "live"
                  ? "Published crawl"
                  : "Curated snapshot"}
            </span>
          </>
        }
      />

      <div className="chip-row" role="tablist" aria-label="Sections">
        {sections.map((item) => (
          <button
            key={item}
            type="button"
            role="tab"
            aria-selected={section === item}
            className={section === item ? "is-active" : ""}
            onClick={() => setSection(item)}
          >
            {item}
          </button>
        ))}
      </div>

      <Card padded={false} className="table-card">
        <table className="dtable knowledge-table">
          <thead>
            <tr>
              <th scope="col">Page</th>
              <th scope="col">Section</th>
              <th scope="col">Type</th>
              <th scope="col">Passages</th>
              <th scope="col">Verified</th>
              <th scope="col"><span className="visually-hidden">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="dtable__note">
                  Loading the corpus…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="dtable__note">
                  No page matches “{query}”. Try a product name, a fee or a document.
                </td>
              </tr>
            ) : (
              displayed.map((page) => (
                <tr key={page.id}>
                  <td>
                    <Link className="dtable__title" to={`/app/knowledge/${page.id}`}>
                      {page.title.split("—")[0]?.trim()}
                    </Link>
                    <small>{page.url.replace("https://www.au.bank.in", "")}</small>
                  </td>
                  <td>{page.section}</td>
                  <td>
                    <span className="filetype">{page.pageType.toUpperCase()}</span>
                  </td>
                  <td className="dtable__num">{page.chunks || "—"}</td>
                  <td>{formatDate(page.lastVerified)}</td>
                  <td className="dtable__end">
                    <Link
                      className="icon-link"
                      to={`/app/knowledge/${page.id}`}
                      aria-label="Open page"
                    >
                      <ArrowUpRight size={15} />
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>

      {maxPage > 0 && (
        <div className="chip-row" aria-label="Source pagination">
          <button
            type="button"
            onClick={() => setPageIndex(currentPage - 1)}
            disabled={currentPage === 0}
          >
            Previous
          </button>
          <span>
            Page {currentPage + 1} of {maxPage + 1}
          </span>
          <button
            type="button"
            onClick={() => setPageIndex(currentPage + 1)}
            disabled={currentPage === maxPage}
          >
            Next
          </button>
        </div>
      )}
      {source === "snapshot" && (
        <p className="page-note">
          <FileText size={13} /> Figures in the curated snapshot are illustrative.
        </p>
      )}
    </div>
  );
}
