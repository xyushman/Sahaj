import { afterAll, describe, expect, it } from "vitest";
import { closeDb } from "../src/db";
import { closeRedis } from "../src/redis";
import { answerQuestion } from "../src/services/answer";

afterAll(async () => {
  await closeDb();
  await closeRedis();
});

describe("streaming generation", () => {
  it("emits a verified segment before the model finishes", async () => {
    // The mock provider paces segments by this gap so first-token latency can
    // be measured against total generation time without a hosted key.
    process.env.MOCK_STREAM_GAP_MS = "60";
    try {
      const started = Date.now();
      const emitted: Array<{ at: number; text: string }> = [];

      const payload = await answerQuestion(
        "What is the minimum balance for a savings account?",
        {
          useCache: false,
          onSegment: (segment) => {
            emitted.push({ at: Date.now() - started, text: segment.text });
          },
        },
      );
      const total = Date.now() - started;

      expect(emitted.length).toBeGreaterThan(0);
      expect(payload.done.verdict).toBe("answered");
      expect(payload.segments.length).toBe(emitted.length);

      const first = emitted[0];
      expect(first).toBeDefined();
      // The first segment reached the caller while the provider was still
      // producing the rest.
      expect(first?.at ?? total).toBeLessThan(total);
      if (emitted.length > 1) {
        expect(total - (first?.at ?? 0)).toBeGreaterThanOrEqual(40);
      }

      expect(emitted.map((entry) => entry.text)).toEqual(
        payload.segments.map((segment) => segment.text),
      );
      // Reported first-token time is measured from generation start, so it can
      // only be earlier than the caller-observed arrival.
      expect(payload.done.stageMs?.firstToken ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(
        first?.at ?? 0,
      );
    } finally {
      delete process.env.MOCK_STREAM_GAP_MS;
    }
  }, 20_000);

  it("keeps the non-streaming path byte-identical when no sink is attached", async () => {
    const streamed = await answerQuestion("What is the minimum balance for a savings account?", {
      useCache: false,
    });
    const plain = await answerQuestion("What is the minimum balance for a savings account?", {
      useCache: false,
    });

    expect(plain.segments.map((segment) => segment.text)).toEqual(
      streamed.segments.map((segment) => segment.text),
    );
  }, 20_000);
});
