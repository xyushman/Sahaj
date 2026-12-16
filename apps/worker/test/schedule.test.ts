import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { scheduleConfig, scheduleCrawlIfDue } from "../src/schedule";

const base = process.env.DATABASE_URL;
const schema = "schedule_test_" + randomUUID().replaceAll("-", "");
let db: pg.Pool;
let admin: pg.Pool;

beforeAll(async () => {
  if (!base) return;
  admin = new pg.Pool({ connectionString: base });
  await admin.query(`CREATE SCHEMA ${schema}`);
  db = new pg.Pool({ connectionString: base, options: `-c search_path=${schema},public` });
  const migrations = new URL("../../../db/migrations/", import.meta.url);
  const files = (await readdir(migrations)).filter((file) => file.endsWith(".sql")).sort();
  for (const file of files) await db.query(await readFile(new URL(file, migrations), "utf8"));
});

afterAll(async () => {
  if (!base) return;
  await db?.end();
  await admin?.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await admin?.end();
});

it.skipIf(!base)(
  "queues one scheduled crawl per 24-hour window and none while one is active",
  async () => {
    const now = new Date("2026-12-16T09:00:00Z");
    const hour = 3_600_000;

    // No history: a scheduled run is immediately due.
    const first = await scheduleCrawlIfDue(db, { now, intervalMs: 24 * hour });
    expect(first).toBeTruthy();
    expect(await scheduleCrawlIfDue(db, { now, intervalMs: 24 * hour })).toBeNull();

    // A failed scheduled attempt still counts as the window's attempt: no
    // tight retry loop against a blocked upstream.
    await db.query("UPDATE crawl_runs SET status = 'failed', finished_at = $1 WHERE id = $2", [
      new Date(now.getTime() + 60_000),
      first,
    ]);
    expect(
      await scheduleCrawlIfDue(db, {
        now: new Date(now.getTime() + 2 * hour),
        intervalMs: 24 * hour,
      }),
    ).toBeNull();

    // A successful run starts a fresh 24-hour window.
    await db.query("UPDATE crawl_runs SET status = 'succeeded', finished_at = $1 WHERE id = $2", [
      new Date(now.getTime() + 4 * hour),
      first,
    ]);
    expect(
      await scheduleCrawlIfDue(db, {
        now: new Date(now.getTime() + 23 * hour),
        intervalMs: 24 * hour,
      }),
    ).toBeNull();
    const second = await scheduleCrawlIfDue(db, {
      now: new Date(now.getTime() + 28 * hour + 1),
      intervalMs: 24 * hour,
    });
    expect(second).toBeTruthy();
    const row = await db.query<{ trigger_type: string; triggered_by: string }>(
      "SELECT trigger_type, triggered_by FROM crawl_runs WHERE id = $1",
      [second],
    );
    expect(row.rows[0]).toEqual({ trigger_type: "schedule", triggered_by: "scheduler" });

    // While it is queued nothing else is queued, even with a later clock.
    expect(
      await scheduleCrawlIfDue(db, {
        now: new Date(now.getTime() + 80 * hour),
        intervalMs: 24 * hour,
      }),
    ).toBeNull();

    // An archive import is not a live success and never satisfies the window:
    // the live success is still from +4h and the failed attempt from +28h.
    await db.query("UPDATE crawl_runs SET status = 'failed' WHERE id = $1", [second]);
    await db.query(
      "INSERT INTO crawl_runs (index_version, trigger_type, source, source_label, source_captured_at, status, finished_at) VALUES (1, 'manual', 'archive', 'fixture', now(), 'succeeded', $1)",
      [new Date(now.getTime() + 50 * hour)],
    );
    const third = await scheduleCrawlIfDue(db, {
      now: new Date(now.getTime() + 53 * hour),
      intervalMs: 24 * hour,
    });
    expect(third).toBeTruthy();
    // The new scheduled attempt is at +53h. A success finishes at +54h.
    await db.query("UPDATE crawl_runs SET status = 'succeeded', finished_at = $1 WHERE id = $2", [
      new Date(now.getTime() + 54 * hour),
      third,
    ]);
    expect(
      await scheduleCrawlIfDue(db, {
        now: new Date(now.getTime() + 77 * hour),
        intervalMs: 24 * hour,
      }),
    ).toBeNull();
    expect(
      await scheduleCrawlIfDue(db, {
        now: new Date(now.getTime() + 78 * hour + 1),
        intervalMs: 24 * hour,
      }),
    ).toBeTruthy();

    // Disabled is disabled.
    expect(
      await scheduleCrawlIfDue(db, { now: new Date(now.getTime() + 400 * hour), enabled: false }),
    ).toBeNull();
  },
);

it.skipIf(!base)("two workers racing at the same instant queue exactly one run", async () => {
  await db.query("DELETE FROM crawl_runs");
  const now = new Date("2026-12-17T00:00:00Z");
  const results = await Promise.all(
    Array.from({ length: 4 }, () => scheduleCrawlIfDue(db, { now, intervalMs: 24 * 3_600_000 })),
  );
  expect(results.filter(Boolean)).toHaveLength(1);
  const count = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM crawl_runs");
  expect(count.rows[0]?.n).toBe(1);
});

it("parses the schedule environment with safe bounds", () => {
  expect(scheduleConfig({})).toEqual({
    enabled: true,
    intervalMs: 24 * 3_600_000,
    staleAfterMs: 180 * 24 * 3_600_000,
  });
  expect(scheduleConfig({ CRAWL_REFRESH_HOURS: "6", CRAWL_STALE_AFTER_DAYS: "30" })).toEqual({
    enabled: true,
    intervalMs: 6 * 3_600_000,
    staleAfterMs: 30 * 24 * 3_600_000,
  });
  expect(scheduleConfig({ CRAWL_SCHEDULE: "off" }).enabled).toBe(false);
  expect(() => scheduleConfig({ CRAWL_REFRESH_HOURS: "0" })).toThrow();
  expect(() => scheduleConfig({ CRAWL_REFRESH_HOURS: "721" })).toThrow();
  expect(() => scheduleConfig({ CRAWL_REFRESH_HOURS: "1.5" })).toThrow();
});
