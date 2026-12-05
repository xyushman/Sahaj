import type { FastifyInstance } from "fastify";
import { DEMO_WIDGET_CONFIG, WidgetConfigSchema } from "@sahaj/types";

export async function widgetConfigRoutes(app: FastifyInstance): Promise<void> {
  app.get("/v1/widget/config", async (_req, reply) => {
    reply.header("cache-control", "public, max-age=300");
    return WidgetConfigSchema.parse(DEMO_WIDGET_CONFIG);
  });
}
