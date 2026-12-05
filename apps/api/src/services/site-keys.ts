import { createHash } from "node:crypto";
import { env } from "../config";
import { query } from "../db";
import { forbidden, unauthorized } from "../lib/errors";

export async function resolveSiteKeyId(key: unknown): Promise<string | null> {
  if (typeof key !== "string" || key.length === 0) return null;
  try {
    const keyHash = createHash("sha256").update(key).digest("hex");
    const result = await query<{ id: string }>(
      "SELECT id FROM site_keys WHERE key_hash = $1 AND status = 'active'",
      [keyHash],
    );
    return result.rows[0]?.id ?? null;
  } catch {
    return null;
  }
}

export async function assertSiteKey(key: unknown, origin?: string): Promise<void> {
  if (typeof key !== "string" || key.trim().length === 0) {
    throw unauthorized();
  }

  // Local development accepts any non-empty key; production checks the hash.
  if (env.SAHAJ_DEV_ALLOW_ANY_KEY) return;

  const keyHash = createHash("sha256").update(key).digest("hex");
  const result = await query<{ allowed_origins: string[] }>(
    "SELECT allowed_origins FROM site_keys WHERE key_hash = $1 AND status = 'active'",
    [keyHash],
  );

  const row = result.rows[0];
  if (!row) throw unauthorized("Unknown site key");

  if (origin && row.allowed_origins.length > 0 && !row.allowed_origins.includes(origin)) {
    throw forbidden();
  }
}
