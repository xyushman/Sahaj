import { randomUUID } from "node:crypto";
import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import { allowedOrigins, env } from "./config";
import { AppError } from "./lib/errors";
import { adminRoutes } from "./routes/admin";
import { chatRoutes } from "./routes/chat";
import { feedbackRoutes } from "./routes/feedback";
import { healthRoutes } from "./routes/health";
import { journeyRoutes } from "./routes/journeys";
import { metricsRoutes } from "./routes/metrics";
import { searchRoutes } from "./routes/search";
import { sessionRoutes } from "./routes/sessions";
import { sourceRoutes } from "./routes/sources";
import { suggestionRoutes } from "./routes/suggestions";
import { widgetConfigRoutes } from "./routes/widget-config";

export interface BuildServerOptions {
  logger?: boolean;
}

export async function buildServer(options: BuildServerOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ? { level: env.LOG_LEVEL } : false,
    bodyLimit: 64 * 1024,
    // Only trust forwarding headers when the deploy says a proxy sits in front;
    // otherwise a caller could forge its own rate-limit identity.
    trustProxy: env.TRUST_PROXY,
    requestTimeout: 60_000,
    genReqId: (req) => {
      const incoming = req.headers["x-request-id"];
      return typeof incoming === "string" && incoming.length > 0 ? incoming : randomUUID();
    },
  });

  await app.register(cors, {
    origin: env.NODE_ENV === "production" ? allowedOrigins : true,
    methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "content-type",
      "accept",
      "authorization",
      "x-admin-token",
      "x-request-id",
      "x-sahaj-key",
      "x-session-token",
    ],
    exposedHeaders: ["x-request-id"],
    maxAge: 600,
  });

  app.addHook("onSend", async (req, reply) => {
    reply.header("x-request-id", req.id);
    reply.header("x-content-type-options", "nosniff");
    reply.header("referrer-policy", "strict-origin-when-cross-origin");
    reply.header("x-frame-options", "DENY");
    reply.header("permissions-policy", "camera=(), microphone=(), geolocation=()");
  });

  app.setErrorHandler((error, req, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        error: error.message,
        code: error.code,
        ...(error.fields ? { fields: error.fields } : {}),
        requestId: req.id,
      });
    }

    const asFastifyError = error as { statusCode?: unknown; message?: unknown };
    const status = typeof asFastifyError.statusCode === "number" ? asFastifyError.statusCode : 0;
    if (status >= 400 && status < 500) {
      return reply.status(status).send({
        error:
          typeof asFastifyError.message === "string" && asFastifyError.message.length > 0
            ? asFastifyError.message
            : "Invalid request",
        code: status === 415 ? "UNSUPPORTED_MEDIA_TYPE" : "BAD_REQUEST",
        requestId: req.id,
      });
    }

    req.log.error({ err: error }, "unhandled error");
    return reply.status(500).send({
      error: "Something went wrong.",
      code: "INTERNAL",
      requestId: req.id,
    });
  });

  app.setNotFoundHandler((req, reply) => {
    reply.status(404).send({
      error: `Route ${req.method} ${req.url} not found`,
      code: "NOT_FOUND",
      requestId: req.id,
    });
  });

  await app.register(healthRoutes);
  await app.register(sessionRoutes);
  await app.register(chatRoutes);
  await app.register(searchRoutes);
  await app.register(sourceRoutes);
  await app.register(suggestionRoutes);
  await app.register(journeyRoutes);
  await app.register(widgetConfigRoutes);
  await app.register(feedbackRoutes);
  await app.register(adminRoutes);
  await app.register(metricsRoutes);

  return app;
}
