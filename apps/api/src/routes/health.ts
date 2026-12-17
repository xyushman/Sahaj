import type { FastifyInstance } from "fastify";
import { HealthResponseSchema } from "@sahaj/types";
import { CORPUS_VERSION, CORPUS_PAGES, CORPUS_FACTS, allChunks } from "@sahaj/corpus";
import { env, geminiApiKeys } from "../config";
import { getIndexVersion, pingDb } from "../db";
import { pingRedis } from "../redis";
import { ai, chatModelId, embeddingModelId } from "../ai";
import { breakerSnapshot } from "../services/breaker";

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get("/v1/health", async () => {
    const [db, redis, llm] = await Promise.all([pingDb(), pingRedis(), pingLlm()]);
    const indexVersion = db === "ok" ? await getIndexVersion() : 1;
    const breaker = breakerSnapshot();

    return HealthResponseSchema.parse({
      status:
        db === "ok" && redis === "ok" && llm === "ok" && breaker.status === "closed"
          ? "ok"
          : "degraded",
      indexVersion,
      deps: { db, redis, llm },
      provider: ai.chat.name,
      modeling: env.CHAT_PROVIDER === "unsloth" ? env.UNSLOTH_CHAT_MODEL : undefined,
      model: chatModelId,
      embeddingModel: embeddingModelId,
      geminiKeys:
        env.CHAT_PROVIDER === "gemini" || env.EMBEDDING_PROVIDER === "gemini"
          ? geminiApiKeys.length
          : undefined,
      breaker,
      corpus: {
        version: CORPUS_VERSION,
        pages: CORPUS_PAGES.length,
        chunks: allChunks().length,
        facts: CORPUS_FACTS.length,
      },
    });
  });

  // Kubernetes-style probes: liveness must not depend on Postgres.
  app.get("/v1/health/live", async (_req, reply) => {
    reply.header("cache-control", "no-store");
    return { status: "ok" };
  });

  app.get("/v1/health/ready", async (_req, reply) => {
    const [db, llm] = await Promise.all([pingDb(), pingLlm()]);
    const ready = db === "ok" && llm === "ok";
    reply.status(ready ? 200 : 503).header("cache-control", "no-store");
    return { ready, deps: { db, llm } };
  });
}

async function pingLlm(): Promise<"ok" | "down"> {
  if (env.CHAT_PROVIDER === "mock") return "ok";

  if (env.CHAT_PROVIDER === "unsloth") {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 500);
    try {
      const res = await fetch(`${trimSlash(env.UNSLOTH_BASE_URL)}/models`, {
        signal: controller.signal,
        headers: { authorization: `Bearer ${env.UNSLOTH_API_KEY || "local"}` },
      });
      return res.ok ? "ok" : "down";
    } catch {
      return "down";
    } finally {
      clearTimeout(timer);
    }
  }

  if (env.CHAT_PROVIDER === "gemini") return geminiApiKeys.length > 0 ? "ok" : "down";
  if (env.CHAT_PROVIDER === "grok") return env.XAI_API_KEY ? "ok" : "down";
  if (env.CHAT_PROVIDER === "openai") return env.OPENAI_API_KEY ? "ok" : "down";
  return "ok";
}

function trimSlash(value: string): string {
  return value.replace(/\/+$/, "");
}
