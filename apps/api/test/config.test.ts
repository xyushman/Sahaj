import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const cwd = fileURLToPath(new URL("..", import.meta.url));

function boot(overrides: Record<string, string>) {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: "production",
    SESSION_SECRET: "a".repeat(48),
    ADMIN_TOKEN: "b".repeat(32),
    SAHAJ_DEV_ALLOW_ANY_KEY: "false",
    ALLOWED_ORIGINS: "https://sahaj.example",
    DATABASE_URL: "postgres://sahaj:strong-password@db:5432/sahaj",
    CHAT_PROVIDER: "gemini",
    EMBEDDING_PROVIDER: "gemini",
    GEMINI_API_KEY: "test-key",
    ...overrides,
  };
  return spawnSync(process.execPath, ["--import", "tsx", "-e", "import('./src/config.ts')"], {
    cwd,
    env,
    encoding: "utf8",
    timeout: 30_000,
  });
}

describe("production configuration", () => {
  it("boots with strong secrets and a real provider", () => {
    const result = boot({});
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  });

  it("refuses the demo admin token", () => {
    const result = boot({ ADMIN_TOKEN: "dev-admin-token" });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("ADMIN_TOKEN");
  });

  it("refuses any-key mode", () => {
    const result = boot({ SAHAJ_DEV_ALLOW_ANY_KEY: "true" });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("SAHAJ_DEV_ALLOW_ANY_KEY");
  });

  it("refuses mock providers and a missing key", () => {
    const result = boot({ CHAT_PROVIDER: "gemini", GEMINI_API_KEY: "" });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("GEMINI_API_KEY");
  });

  it("accepts GEMINI_API_KEYS instead of a single GEMINI_API_KEY", () => {
    const result = boot({ GEMINI_API_KEY: "", GEMINI_API_KEYS: "key-one,key-two" });
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  });

  it("merges, trims and dedupes GEMINI_API_KEY and GEMINI_API_KEYS in order", () => {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_ENV: "production",
      SESSION_SECRET: "a".repeat(48),
      ADMIN_TOKEN: "b".repeat(32),
      SAHAJ_DEV_ALLOW_ANY_KEY: "false",
      ALLOWED_ORIGINS: "https://sahaj.example",
      DATABASE_URL: "postgres://sahaj:strong-password@db:5432/sahaj",
      CHAT_PROVIDER: "gemini",
      EMBEDDING_PROVIDER: "gemini",
      GEMINI_API_KEY: "key-one",
      GEMINI_API_KEYS: " key-two, key-three\nkey-one ",
    };
    const result = spawnSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "-e",
        "import('./src/config.ts').then((m) => console.log(JSON.stringify(m.geminiApiKeys)))",
      ],
      { cwd, env, encoding: "utf8", timeout: 30_000 },
    );
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('["key-one","key-two","key-three"]');
  });

  it("refuses the demo database password", () => {
    const result = boot({ DATABASE_URL: "postgres://sahaj:sahaj@db:5432/sahaj" });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("DATABASE_URL");
  });
});
