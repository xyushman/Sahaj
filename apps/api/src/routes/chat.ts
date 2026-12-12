import type { FastifyInstance } from "fastify";
import { ChatRequestSchema, ChatResultSchema, type ChatResult } from "@sahaj/types";
import { scrubInput } from "@sahaj/guard";
import { env } from "../config";
import { parseOrThrow } from "../lib/validate";
import { AppError } from "../lib/errors";
import { verifySessionToken } from "../lib/token";
import { startSse, writeSse } from "../lib/sse";
import { answerQuestion, type AnswerPayload } from "../services/answer";
import { recordError, recordRequest } from "../services/metrics";
import { checkChatRateLimit } from "../services/rate-limit";
import { persistTurn } from "../services/persist";

export async function chatRoutes(app: FastifyInstance): Promise<void> {
  app.post("/v1/chat", async (req, reply) => {
    recordRequest();
    const body = parseOrThrow(ChatRequestSchema, req.body);
    assertSession(req.headers["x-session-token"], body.sessionId);

    const limit = await checkChatRateLimit(body.sessionId, req.ip);
    if (!limit.allowed) {
      reply.header("retry-after", String(limit.retryAfter));
      throw new AppError(429, "RATE_LIMITED", "Too many messages. Please wait a moment.");
    }

    const wantsStream =
      (req.query as { stream?: string }).stream !== "false" &&
      (req.headers.accept ?? "").includes("text/event-stream");
    const scrubbed = scrubInput(body.message).redacted;

    let payload: AnswerPayload;
    try {
      payload = await answerQuestion(body.message, {
        sessionId: body.sessionId,
        lang: body.lang,
      });
    } catch (error) {
      recordError();
      const message = error instanceof Error ? error.message : "unknown error";
      const isUpstream = message.startsWith("UPSTREAM:");

      if (!wantsStream) {
        throw new AppError(
          isUpstream ? 503 : 500,
          isUpstream ? "UPSTREAM_UNAVAILABLE" : "INTERNAL",
          isUpstream
            ? "The assistant is temporarily unavailable. Showing search results instead."
            : "Something went wrong while answering.",
        );
      }

      reply.hijack();
      startSse(reply.raw, req.headers.origin, req.id);
      writeSse(reply.raw, "error", {
        error: "The assistant is temporarily unavailable. Showing search results instead.",
        code: isUpstream ? "UPSTREAM_UNAVAILABLE" : "INTERNAL",
        requestId: req.id,
      });
      reply.raw.end();
      return;
    }

    if (!wantsStream) {
      const result: ChatResult = ChatResultSchema.parse({
        meta: payload.meta,
        segments: payload.segments,
        facts: payload.facts,
        citations: payload.citations,
        followups: payload.followups,
        handoff: payload.handoff,
        done: payload.done,
      });

      await persistTurn(body.sessionId, scrubbed, payload);
      return result;
    }

    reply.hijack();
    startSse(reply.raw, req.headers.origin, req.id);

    writeSse(reply.raw, "meta", payload.meta);
    writeSse(reply.raw, "status", { stage: "retrieving" });
    writeSse(reply.raw, "status", { stage: "verifying" });
    if (payload.facts.length > 0) writeSse(reply.raw, "facts", payload.facts);

    let firstSegment = true;
    for (const segment of payload.segments) {
      if (!firstSegment) writeSse(reply.raw, "token", { text: "\n\n" });
      firstSegment = false;
      for (const token of segment.text.match(/\s+|\S+/g) ?? [segment.text]) {
        writeSse(reply.raw, "token", { text: token });
      }
      writeSse(reply.raw, "segment", segment);
    }

    writeSse(reply.raw, "citations", payload.citations);
    writeSse(reply.raw, "followups", payload.followups);
    if (payload.handoff) writeSse(reply.raw, "handoff", payload.handoff);
    writeSse(reply.raw, "done", payload.done);

    reply.raw.end();
    await persistTurn(body.sessionId, scrubbed, payload);
  });
}

function assertSession(token: unknown, sessionId: string): void {
  if (typeof token === "string" && token.length > 0) {
    const claims = verifySessionToken(token, env.SESSION_SECRET);
    if (!claims || claims.sub !== sessionId) {
      throw new AppError(401, "UNAUTHENTICATED", "Invalid session token");
    }
    return;
  }

  if (env.NODE_ENV === "production") {
    throw new AppError(401, "UNAUTHENTICATED", "Missing session token");
  }
}
