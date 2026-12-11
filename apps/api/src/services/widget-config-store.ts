import { DEMO_WIDGET_CONFIG, WidgetConfigSchema, type WidgetConfig } from "@sahaj/types";
import { query } from "../db";

export interface ConfigVersionRecord {
  version: number;
  status: "draft" | "published" | "rolled_back";
  config: WidgetConfig;
  createdAt: string;
  publishedAt: string | null;
  createdBy: string;
}

const memoryVersions: ConfigVersionRecord[] = [
  {
    version: DEMO_WIDGET_CONFIG.version,
    status: "published",
    config: DEMO_WIDGET_CONFIG,
    createdAt: new Date("2026-12-10T02:14:00.000Z").toISOString(),
    publishedAt: new Date("2026-12-10T02:14:00.000Z").toISOString(),
    createdBy: "seed",
  },
];
let memoryPublished: WidgetConfig = DEMO_WIDGET_CONFIG;

export async function getPublishedConfig(): Promise<WidgetConfig> {
  try {
    const result = await query<{ config: WidgetConfig }>(
      `SELECT config FROM config_versions
        WHERE status = 'published'
        ORDER BY version DESC
        LIMIT 1`,
    );
    const config = result.rows[0]?.config;
    if (config) {
      const parsed = WidgetConfigSchema.safeParse(config);
      if (parsed.success) return parsed.data;
    }
  } catch {
    // Memory fallback below.
  }
  return memoryPublished;
}

export async function listConfigVersions(): Promise<ConfigVersionRecord[]> {
  try {
    const result = await query<{
      version: number;
      status: "draft" | "published" | "rolled_back";
      config: WidgetConfig;
      created_at: Date;
      published_at: Date | null;
      created_by: string;
    }>(
      `SELECT version, status, config, created_at, published_at, created_by
         FROM config_versions
        ORDER BY version DESC
        LIMIT 30`,
    );
    if (result.rows.length > 0) {
      return result.rows.map((row) => ({
        version: row.version,
        status: row.status,
        config: WidgetConfigSchema.parse(row.config),
        createdAt: row.created_at.toISOString(),
        publishedAt: row.published_at ? row.published_at.toISOString() : null,
        createdBy: row.created_by,
      }));
    }
  } catch {
    // Memory fallback below.
  }
  return [...memoryVersions].sort((a, b) => b.version - a.version);
}

export async function saveConfigDraft(
  config: WidgetConfig,
  actor: string,
): Promise<ConfigVersionRecord> {
  const versions = await listConfigVersions();
  const nextVersion = Math.max(0, ...versions.map((item) => item.version)) + 1;
  const record: ConfigVersionRecord = {
    version: nextVersion,
    status: "draft",
    config: { ...config, version: nextVersion },
    createdAt: new Date().toISOString(),
    publishedAt: null,
    createdBy: actor,
  };

  try {
    await query(
      `INSERT INTO config_versions (version, config, status, created_by)
       VALUES ($1, $2, 'draft', $3)`,
      [record.version, JSON.stringify(record.config), actor],
    );
    await query(
      `INSERT INTO audit_log (actor, action, entity, entity_id, after)
       VALUES ($1, 'config.draft.create', 'config_version', $2, $3)`,
      [actor, String(record.version), JSON.stringify(record.config)],
    );
  } catch {
    // The in-memory copy keeps the demo usable without Postgres.
  }

  memoryVersions.push(record);
  return record;
}

export async function publishConfig(version: number, actor: string): Promise<ConfigVersionRecord> {
  const versions = await listConfigVersions();
  const target = versions.find((item) => item.version === version);
  if (!target) throw new Error(`Config version ${version} not found`);

  try {
    await query(`UPDATE config_versions SET status = 'rolled_back' WHERE status = 'published'`);
    await query(
      `UPDATE config_versions SET status = 'published', published_at = now() WHERE version = $1`,
      [version],
    );
    await query(
      `INSERT INTO audit_log (actor, action, entity, entity_id, after)
       VALUES ($1, 'config.publish', 'config_version', $2, $3)`,
      [actor, String(version), JSON.stringify(target.config)],
    );
  } catch {
    // Memory fallback.
  }

  for (const item of memoryVersions) {
    if (item.status === "published") item.status = "rolled_back";
  }
  const memoryTarget = memoryVersions.find((item) => item.version === version);
  if (memoryTarget) {
    memoryTarget.status = "published";
    memoryTarget.publishedAt = new Date().toISOString();
    memoryPublished = memoryTarget.config;
  } else {
    memoryPublished = target.config;
  }

  return { ...target, status: "published", publishedAt: new Date().toISOString() };
}
