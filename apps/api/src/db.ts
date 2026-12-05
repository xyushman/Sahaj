import pg from "pg";
import type { Pool as PgPool } from "pg";
import { env } from "./config";

const { Pool } = pg;

let pool: PgPool | undefined;

export function getPool(): PgPool {
  if (!pool) {
    pool = new Pool({
      connectionString: env.DATABASE_URL,
      max: 8,
      connectionTimeoutMillis: 800,
      idleTimeoutMillis: 10_000,
    });
    // An idle client can fail after a DB restart; never let that crash the API.
    pool.on("error", () => undefined);
  }
  return pool;
}

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  values: unknown[] = [],
): Promise<pg.QueryResult<T>> {
  return getPool().query<T>(text, values);
}

export async function pingDb(): Promise<"ok" | "down"> {
  try {
    await getPool().query("SELECT 1");
    return "ok";
  } catch {
    return "down";
  }
}

export async function getIndexVersion(): Promise<number> {
  try {
    const result = await query<{ active_index_version: number }>(
      "SELECT active_index_version FROM index_state WHERE id = 1",
    );
    return result.rows[0]?.active_index_version ?? 1;
  } catch {
    return 1;
  }
}

export async function closeDb(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = undefined;
  }
}
