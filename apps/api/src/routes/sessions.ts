import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { SessionRequestSchema, SessionResponseSchema } from "@sahaj/types";
import { env } from "../config";
import { query } from "../db";
import { parseOrThrow } from "../lib/validate";
import { signSessionToken } from "../lib/token";
import { assertSiteKey, resolveSiteKeyId } from "../services/site-keys";
import { getPublishedConfig } from "../services/widget-config-store";
import { consumeRateLimit } from "../services/rate-limit";
import { AppError } from "../lib/errors";

const SESSION_TTL_SECONDS = 1800;

export async function sessionRoutes(app: FastifyInstance): Promise<void> {
  app.post("/v1/sessions", async (req, reply) => {
    const limit = await consumeRateLimit(
      `rl:sessions:${req.ip}`,
      env.RATE_LIMIT_SESSIONS_PER_IP_PER_MIN,
    );
    if (!limit.allowed) {
      reply.header("retry-after", String(limit.retryAfterSeconds));
      throw new AppError(429, "RATE_LIMITED", "Too many sessions. Please wait a moment.");
    }

    const body = parseOrThrow(SessionRequestSchema, req.body);
    await assertSiteKey(req.headers["x-sahaj-key"], req.headers.origin);

    const sessionId = randomUUID();
    const siteKeyId = await resolveSiteKeyId(req.headers["x-sahaj-key"]);
    const config = await getPublishedConfig();

    try {
      await query(
        `INSERT INTO sessions (id, site_key_id, lang_pref, consent_flags)
         VALUES ($1, $2, $3, $4)`,
        [sessionId, siteKeyId, body.lang, JSON.stringify(body.consent ?? {})],
      );
    } catch (error) {
      // The demo must still work when Postgres is not running.
      if (env.NODE_ENV !== "test") {
        req.log.warn({ err: error }, "session persistence skipped");
      }
    }

    const response = SessionResponseSchema.parse({
      sessionId,
      token: signSessionToken(sessionId, env.SESSION_SECRET, SESSION_TTL_SECONDS),
      expiresIn: SESSION_TTL_SECONDS,
      config,
    });

    reply.status(201);
    return response;
  });
}
