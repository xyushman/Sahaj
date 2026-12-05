import type { FastifyInstance } from "fastify";
import { FeedbackRequestSchema } from "@sahaj/types";
import { scrubInput } from "@sahaj/guard";
import { query } from "../db";
import { parseOrThrow } from "../lib/validate";

export async function feedbackRoutes(app: FastifyInstance): Promise<void> {
  app.post("/v1/feedback", async (req, reply) => {
    const body = parseOrThrow(FeedbackRequestSchema, req.body);
    const comment = scrubInput(body.comment).redacted;

    try {
      await query(
        `INSERT INTO feedback (message_id, rating, reason, comment_redacted)
         VALUES ($1, $2, $3, $4)`,
        [body.messageId, body.rating, body.reason ?? null, comment],
      );
    } catch {
      // Feedback must never block the UX; Phase 3 adds a durable outbox.
    }

    reply.status(204).send();
  });
}
