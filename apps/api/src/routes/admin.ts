import { registerFactReviewRoutes } from "./facts";
import { registerCrawlRoutes } from "./crawl";
import { timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { WidgetConfigSchema } from "@sahaj/types";
import {
  CORPUS_AS_OF,
  CORPUS_AS_OF_LABEL,
  CORPUS_FACTS,
  CORPUS_PAGES,
  CORPUS_VERSION,
  allChunks,
} from "@sahaj/corpus";
import { ai } from "../ai";
import { env, officialHosts } from "../config";
import { getIndexVersion, pingDb } from "../db";
import { AppError } from "../lib/errors";
import { reindexCorpus, rollbackIndex } from "../services/corpus-index";
import { getLastBenchmark, isBenchmarkRunning, runBenchmark } from "../services/eval-runner";
import { listGaps } from "../services/gaps";
import { activeCrawl, listLiveSources, liveFactCount } from "../services/live-sources";
import { costSummary } from "../services/cost";
import { metricsSnapshot } from "../services/metrics";
import { classifyIntent } from "../services/intent";
import { normalizeQuery } from "../services/normalize";
import { retrievalDebug } from "../services/retrieval";
import {
  listConfigVersions,
  publishConfig,
  saveConfigDraft,
} from "../services/widget-config-store";

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", async (req) => {
    if (req.url.startsWith("/v1/admin")) assertAdmin(req);
  });

  registerCrawlRoutes(app);
  registerFactReviewRoutes(app);

  app.get("/v1/admin/overview", async () => {
    const indexVersion = await getIndexVersion();
    const benchmark = getLastBenchmark();
    const db = await pingDb();
    const crawl = db === "ok" ? await activeCrawl().catch(() => null) : null;
    const live = crawl ? await listLiveSources(crawl.version) : null;

    return {
      health: {
        status: "ok",
        provider: ai.chat.name,
        embeddings: ai.embeddings.name,
        model: env.CHAT_PROVIDER === "unsloth" ? env.UNSLOTH_CHAT_MODEL : undefined,
        indexVersion,
        db,
        mode: db === "ok" ? "hybrid" : "corpus",
      },
      corpus:
        crawl && live
          ? {
              version: `index-v${crawl.version}`,
              asOf: crawl.finished.toISOString(),
              asOfLabel: crawl.finished.toISOString().slice(0, 10),
              pages: live.length,
              chunks: live.reduce((total, page) => total + page.chunks, 0),
              facts: await liveFactCount(crawl.version),
            }
          : {
              version: CORPUS_VERSION,
              asOf: CORPUS_AS_OF,
              asOfLabel: CORPUS_AS_OF_LABEL,
              pages: CORPUS_PAGES.length,
              chunks: allChunks().length,
              facts: CORPUS_FACTS.length,
            },
      metrics: metricsSnapshot(),
      cost: db === "ok" ? await costSummary() : null,
      gaps: listGaps(8),
      eval: benchmark
        ? {
            ranAt: benchmark.finishedAt,
            summary: benchmark.summary,
            datasetVersion: benchmark.datasetVersion,
          }
        : null,
      evalRunning: isBenchmarkRunning(),
      sources:
        live ??
        CORPUS_PAGES.map((page) => ({
          id: page.id,
          title: page.title,
          url: page.url,
          pageType: page.pageType,
          section: page.section,
          chunks: page.chunks.length,
          lastVerified: page.lastVerified,
          status: "active" as const,
          summary: page.summary,
        })),
      guardrails: [
        {
          label: "Input PII scrubbing",
          detail:
            "Card, Aadhaar, PAN, OTP, PIN, CVV, account, phone and email masked before storage.",
          status: "active",
        },
        {
          label: "Prompt-injection refusal",
          detail: "Instruction-override patterns are refused before retrieval or generation.",
          status: "active",
        },
        {
          label: "Citation required",
          detail: "Every surviving segment cites a chunk that was actually retrieved.",
          status: "active",
        },
        {
          label: "Numeric fidelity",
          detail:
            "Every ₹ amount and percentage is checked against the cited source or Fact Registry.",
          status: "active",
        },
        {
          label: "Advice refusal",
          detail:
            "Personalised investment advice is refused; general product information is allowed.",
          status: "active",
        },
        {
          label: "Output URL allowlist",
          detail: `Only ${officialHosts.join(", ")} links can surface in an answer.`,
          status: "active",
        },
      ],
    };
  });

  app.get("/v1/admin/sources", async () =>
    CORPUS_PAGES.map((page) => ({
      ...page,
      status: "active",
      facts: page.chunks.length,
    })),
  );

  app.get<{ Querystring: { q?: string } }>("/v1/admin/routing", async (req) => {
    const q = (req.query.q ?? "").trim();
    if (q.length === 0) throw new AppError(400, "BAD_REQUEST", "Provide ?q=");
    const intent = await classifyIntent(q);
    const normalized = normalizeQuery(q);
    return {
      query: q,
      intent,
      normalized: {
        tokens: normalized.tokens,
        expandedTokens: normalized.expandedTokens,
        isShort: normalized.isShort,
        hasDevanagari: normalized.hasDevanagari,
      },
      retrieval: retrievalDebug(q),
    };
  });

  app.get("/v1/admin/gaps", async () => ({ gaps: listGaps(100) }));

  app.post("/v1/admin/reindex", async (_req, reply) => {
    const report = await reindexCorpus();
    reply.status(202);
    return report;
  });

  app.post("/v1/admin/index/rollback", async (_req, reply) => {
    const report = await rollbackIndex();
    reply.status(200);
    return report;
  });

  app.get("/v1/admin/configs", async () => ({ versions: await listConfigVersions() }));

  app.post("/v1/admin/configs", async (req, reply) => {
    const config = WidgetConfigSchema.parse(req.body);
    const record = await saveConfigDraft(config, "admin");
    reply.status(201);
    return record;
  });

  app.post<{ Params: { version: string } }>("/v1/admin/configs/:version/publish", async (req) => {
    const version = Number(req.params.version);
    if (!Number.isInteger(version) || version <= 0) {
      throw new AppError(400, "BAD_REQUEST", "version must be a positive integer");
    }
    return publishConfig(version, "admin");
  });

  app.get("/v1/admin/eval/latest", async () => ({
    running: isBenchmarkRunning(),
    report: getLastBenchmark(),
  }));

  app.post("/v1/admin/eval/run", async (_req, reply) => {
    if (isBenchmarkRunning()) {
      throw new AppError(429, "RATE_LIMITED", "A benchmark run is already in progress");
    }
    const result = await runBenchmark();
    reply.status(201);
    return {
      ranAt: result.ranAt,
      datasetVersion: result.report.datasetVersion,
      summary: result.report.summary,
      byLanguage: result.report.byLanguage,
      byCategory: result.report.byCategory,
      cases: result.report.cases,
    };
  });
}

function assertAdmin(req: FastifyRequest): void {
  const provided = req.headers["x-admin-token"];
  if (env.NODE_ENV === "development" && provided === undefined) return;
  if (typeof provided !== "string" || provided.length === 0) {
    throw new AppError(401, "UNAUTHENTICATED", "Missing admin token");
  }
  if (!safeEqual(provided, env.ADMIN_TOKEN)) {
    throw new AppError(401, "UNAUTHENTICATED", "Invalid admin token");
  }
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
