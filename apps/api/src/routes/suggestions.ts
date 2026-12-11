import type { FastifyInstance } from "fastify";
import {
  DEMO_WIDGET_CONFIG,
  SuggestionsQuerySchema,
  SuggestionsResponseSchema,
} from "@sahaj/types";
import { CORPUS_SUGGESTIONS } from "@sahaj/corpus";
import { parseOrThrow } from "../lib/validate";

export async function suggestionRoutes(app: FastifyInstance): Promise<void> {
  app.get("/v1/suggestions", async (req) => {
    const query = parseOrThrow(SuggestionsQuerySchema, req.query);
    const lang = query.lang === "auto" ? "en" : query.lang;
    const configured = DEMO_WIDGET_CONFIG.suggestedQuestions[lang] ?? [];
    const pool = configured.length > 0 ? configured : CORPUS_SUGGESTIONS[lang];
    const prefix = query.prefix.trim().toLowerCase();

    const items = pool
      .filter((item) => prefix.length === 0 || item.toLowerCase().includes(prefix))
      .slice(0, 8);

    return SuggestionsResponseSchema.parse({ items });
  });
}
