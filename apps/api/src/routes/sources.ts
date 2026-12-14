import type { FastifyInstance } from "fastify";
import { CORPUS_AS_OF, CORPUS_VERSION, CORPUS_PAGES, CORPUS_FACTS } from "@sahaj/corpus";
import { AppError } from "../lib/errors";
import {
  activeCrawl,
  listLiveSources,
  liveFactCount,
  liveSourceChunks,
  liveSourceFacts,
} from "../services/live-sources";

export async function sourceRoutes(app: FastifyInstance): Promise<void> {
  app.get("/v1/sources", async (_req, reply) => {
    reply.header("cache-control", "public, max-age=60");
    const crawl = await activeCrawl().catch(() => null);
    if (crawl) {
      return {
        version: `index-v${crawl.version}`,
        asOf: crawl.finished,
        facts: await liveFactCount(crawl.version),
        mode: "crawl",
        source: crawl.source,
        pages: await listLiveSources(crawl.version),
      };
    }
    return {
      mode: "snapshot",
      version: CORPUS_VERSION,
      asOf: CORPUS_AS_OF,
      facts: CORPUS_FACTS.length,
      pages: CORPUS_PAGES.map((page) => ({
        id: page.id,
        title: page.title,
        url: page.url,
        pageType: page.pageType,
        section: page.section,
        chunks: page.chunks.length,
        lastVerified: page.lastVerified,
        summary: page.summary,
        status: "active" as const,
      })),
    };
  });

  app.get<{ Params: { id: string } }>("/v1/sources/:id", async (req, reply) => {
    const crawl = await activeCrawl().catch(() => null);
    if (crawl) {
      const [page] = await listLiveSources(crawl.version, req.params.id);
      if (!page) throw new AppError(404, "NOT_FOUND", "Source is not in the active index");
      reply.header("cache-control", "public, max-age=60");
      return {
        ...page,
        version: `index-v${crawl.version}`,
        asOf: crawl.finished,
        chunks: await liveSourceChunks(crawl.version, page.id),
        facts: await liveSourceFacts(crawl.version, page.id),
      };
    }
    const page = CORPUS_PAGES.find((candidate) => candidate.id === req.params.id);
    if (!page) {
      throw new AppError(404, "NOT_FOUND", `Source ${req.params.id} is not in the corpus`);
    }

    reply.header("cache-control", "public, max-age=60");
    return {
      version: CORPUS_VERSION,
      asOf: CORPUS_AS_OF,
      id: page.id,
      title: page.title,
      url: page.url,
      pageType: page.pageType,
      section: page.section,
      lastVerified: page.lastVerified,
      summary: page.summary,
      status: "active" as const,
      chunks: page.chunks.map((chunk) => ({
        id: chunk.id,
        heading: chunk.heading,
        anchor: chunk.anchor,
        text: chunk.text,
      })),
      facts: CORPUS_FACTS.filter((fact) => fact.pageId === page.id).map((fact) => ({
        id: fact.id,
        product: fact.product,
        attribute: fact.attribute,
        value: fact.value,
        qualifier: fact.qualifier ?? null,
      })),
    };
  });
}
