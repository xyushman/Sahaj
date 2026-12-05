import type { FastifyInstance } from "fastify";
import { DEMO_JOURNEYS, JourneySchema } from "@sahaj/types";
import { AppError } from "../lib/errors";

export async function journeyRoutes(app: FastifyInstance): Promise<void> {
  app.get("/v1/journeys", async () => DEMO_JOURNEYS.map((journey) => JourneySchema.parse(journey)));

  app.get<{ Params: { id: string } }>("/v1/journeys/:id", async (req) => {
    const journey = DEMO_JOURNEYS.find((candidate) => candidate.id === req.params.id);
    if (!journey) {
      throw new AppError(404, "NOT_FOUND", `Journey ${req.params.id} not found`);
    }
    return JourneySchema.parse(journey);
  });
}
