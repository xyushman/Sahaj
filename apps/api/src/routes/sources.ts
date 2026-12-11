import type { FastifyInstance } from "fastify";
import { CORPUS_AS_OF, CORPUS_VERSION, CORPUS_PAGES, CORPUS_FACTS } from "@sahaj/corpus";

export async function sourceRoutes(app: FastifyInstance): Promise<void> {
  app.get("/v1/sources", async (_req, reply) => {
    reply.header("cache-control", "public, max-age=60");
    return {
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
}
