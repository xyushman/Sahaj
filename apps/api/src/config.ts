import { config as loadEnv } from "dotenv";
import { resolve } from "node:path";
import { z } from "zod";
import type { AiConfig } from "@sahaj/ai";

// Works whether the process starts at the repo root or inside apps/api.
loadEnv({ path: resolve(process.cwd(), ".env") });
loadEnv({ path: resolve(process.cwd(), "../../.env") });

const booleanish = (fallback: boolean) =>
  z
    .string()
    .optional()
    .transform((value) => (value === undefined ? fallback : value !== "false"));

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(8080),
  HOST: z.string().default("0.0.0.0"),
  LOG_LEVEL: z.string().default("info"),
  /** Behind nginx/ALB, take the client IP from X-Forwarded-For for rate limits. */
  TRUST_PROXY: booleanish(false),

  DATABASE_URL: z.string().default("postgres://sahaj:sahaj@localhost:5432/sahaj"),
  /** Per-process client pool. Keep it small when a pooler fronts Postgres. */
  DATABASE_POOL_MAX: z.coerce.number().int().positive().max(100).default(8),
  REDIS_URL: z.string().default("redis://localhost:6379"),

  SAHAJ_DEV_ALLOW_ANY_KEY: booleanish(true),
  SESSION_SECRET: z.string().default("dev-only-change-me"),
  ADMIN_TOKEN: z.string().default("dev-admin-token"),
  /** Bearer token for /v1/metrics in production. Unset means not published. */
  METRICS_TOKEN: z.string().optional(),
  /**
   * Hosts whose pages may be cited or linked in an answer. The demo's official
   * site is AU's; a bank running its own deployment sets its own domain. Every
   * entry also admits subdomains, so "au.bank.in" covers "www.au.bank.in".
   */
  OFFICIAL_HOSTS: z.string().default("au.bank.in"),
  ALLOWED_ORIGINS: z
    .string()
    .default("http://localhost:5173,http://localhost:5174,http://localhost:5175"),

  CHAT_PROVIDER: z.enum(["mock", "gemini", "grok", "openai", "bedrock", "unsloth"]).default("mock"),
  EMBEDDING_PROVIDER: z.enum(["mock", "gemini", "openai", "e5", "bedrock"]).default("mock"),
  E5_BASE_URL: z.string().url().default("http://127.0.0.1:8096/v1"),
  RERANK_PROVIDER: z.enum(["none", "bedrock", "mock", "lexical", "flashrank"]).default("lexical"),
  FLASHRANK_URL: z.string().url().default("http://127.0.0.1:8095/rerank"),
  FLASHRANK_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
  EMBEDDING_DIMENSIONS: z.coerce.number().int().positive().default(1024),

  GEMINI_API_KEY: z.string().optional(),
  /** Extra Gemini keys, comma or whitespace separated; rotated with GEMINI_API_KEY. */
  GEMINI_API_KEYS: z.string().optional(),
  /** Override the Gemini API base, e.g. a relay in a supported region. */
  GEMINI_BASE_URL: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().url().optional(),
  ),
  GEMINI_CHAT_MODEL: z.string().default("gemini-3.5-flash-lite"),
  GEMINI_EMBEDDING_MODEL: z.string().default("gemini-embedding-2"),
  /** Gemini 3.x reasoning level. Defaults to "low" for gemini-3 models. */
  GEMINI_THINKING_LEVEL: z.enum(["low", "high"]).optional(),
  /** Gemini 2.5 reasoning budget; 0 disables thinking. Ignored for gemini-3 models. */
  GEMINI_THINKING_BUDGET: z.coerce.number().int().min(0).optional(),

  XAI_API_KEY: z.string().optional(),
  XAI_BASE_URL: z.string().default("https://api.x.ai/v1"),
  XAI_CHAT_MODEL: z.string().default("grok-3-mini"),

  OPENAI_API_KEY: z.string().optional(),
  OPENAI_BASE_URL: z.string().default("https://api.openai.com/v1"),
  OPENAI_CHAT_MODEL: z.string().default("gpt-4o-mini"),
  OPENAI_EMBEDDING_MODEL: z.string().default("text-embedding-3-small"),

  // Unsloth Desktop / Studio serve an OpenAI-compatible endpoint (default :8888).
  UNSLOTH_BASE_URL: z.string().default("http://127.0.0.1:8888/v1"),
  UNSLOTH_API_KEY: z.string().default("local"),
  UNSLOTH_CHAT_MODEL: z.string().default("local-model"),
  UNSLOTH_REASONING_EFFORT: z.enum(["none", "low", "medium", "high"]).optional(),
  UNSLOTH_MAX_TOKENS: z.coerce.number().int().positive().optional(),
  UNSLOTH_JSON_SCHEMA: booleanish(false),

  /** Hard per-call deadlines. A slow model must degrade, not hold a request open. */
  LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
  EMBEDDING_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
  /** Extra attempts after the first failure, each with jittered backoff. */
  LLM_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  /** Consecutive failures that open the circuit. */
  LLM_BREAKER_FAILURES: z.coerce.number().int().positive().default(5),
  /** How long an open circuit skips the model before one probe is allowed. */
  LLM_BREAKER_COOLDOWN_MS: z.coerce.number().int().positive().default(30_000),
  /** Override the built-in list price for the configured chat model, USD per 1M tokens. */
  CHAT_INPUT_USD_PER_MTOK: z.coerce.number().nonnegative().optional(),
  CHAT_OUTPUT_USD_PER_MTOK: z.coerce.number().nonnegative().optional(),

  // Optional fine-tuned intent router served through the same local endpoint.
  INTENT_PROVIDER: z.enum(["rules", "local"]).default("rules"),
  INTENT_BASE_URL: z.string().optional(),
  INTENT_MODEL: z.string().optional(),
  INTENT_TIMEOUT_MS: z.coerce.number().int().positive().default(900),

  RATE_LIMIT_ENABLED: booleanish(true),
  RATE_LIMIT_PER_SESSION_PER_MIN: z.coerce.number().int().positive().default(15),
  RATE_LIMIT_PER_IP_PER_MIN: z.coerce.number().int().positive().default(60),
  /** Session minting is cheap but unlimited minting is not. */
  RATE_LIMIT_SESSIONS_PER_IP_PER_MIN: z.coerce.number().int().positive().default(30),
  /** Search embeds the query, so it costs money too. */
  RATE_LIMIT_SEARCH_PER_IP_PER_MIN: z.coerce.number().int().positive().default(40),
  ANSWER_CACHE_ENABLED: booleanish(true),
  ANSWER_CACHE_TTL_SECONDS: z.coerce.number().int().positive().default(300),
  RETRIEVAL_TOP_K: z.coerce.number().int().positive().default(6),
  RETRIEVAL_MIN_SCORE: z.coerce.number().min(0).max(1).default(0.12),
  VERIFIER_STRICT: booleanish(true),
});

export const env = EnvSchema.parse(process.env);

/** Primary key first, then any comma/space-separated extras, deduplicated. */
function geminiKeyList(value: { GEMINI_API_KEY?: string; GEMINI_API_KEYS?: string }): string[] {
  const keys = [value.GEMINI_API_KEY ?? "", ...(value.GEMINI_API_KEYS ?? "").split(/[,\s]+/)]
    .map((key) => key.trim())
    .filter((key) => key.length > 0);
  return [...new Set(keys)];
}

export const geminiApiKeys = geminiKeyList(env);

const DEV_SESSION_SECRET = "dev-only-change-me";
const DEV_ADMIN_TOKEN = "dev-admin-token";

/**
 * Production must fail closed on the values that are safe only on a laptop.
 * These are boot errors, not warnings: a deploy that quietly runs with the
 * demo admin token or the all-keys-accepted switch is worse than no deploy.
 */
function productionProblems(value: z.infer<typeof EnvSchema>): string[] {
  if (value.NODE_ENV !== "production") return [];
  const problems: string[] = [];

  if (value.SESSION_SECRET === DEV_SESSION_SECRET || value.SESSION_SECRET.length < 32) {
    problems.push("SESSION_SECRET must be a random value of at least 32 characters");
  }
  if (value.ADMIN_TOKEN === DEV_ADMIN_TOKEN || value.ADMIN_TOKEN.length < 24) {
    problems.push("ADMIN_TOKEN must be a random value of at least 24 characters");
  }
  if (value.SAHAJ_DEV_ALLOW_ANY_KEY) {
    problems.push("SAHAJ_DEV_ALLOW_ANY_KEY must be false");
  }
  const origins = value.ALLOWED_ORIGINS.split(",").map((origin) => origin.trim());
  if (origins.length === 0 || origins.some((origin) => !origin || origin === "*")) {
    problems.push("ALLOWED_ORIGINS must name the exact product origins, not *");
  }
  try {
    const url = new URL(value.DATABASE_URL);
    if (url.username === "sahaj" && url.password === "sahaj") {
      problems.push("DATABASE_URL still carries the demo database password");
    }
  } catch {
    problems.push("DATABASE_URL is not a valid connection URL");
  }
  if (value.CHAT_PROVIDER === "gemini" && geminiKeyList(value).length === 0) {
    problems.push("CHAT_PROVIDER=gemini needs GEMINI_API_KEY or GEMINI_API_KEYS");
  }
  if (value.EMBEDDING_PROVIDER === "gemini" && geminiKeyList(value).length === 0) {
    problems.push("EMBEDDING_PROVIDER=gemini needs GEMINI_API_KEY or GEMINI_API_KEYS");
  }
  if (value.CHAT_PROVIDER === "openai" && !value.OPENAI_API_KEY) {
    problems.push("CHAT_PROVIDER=openai needs OPENAI_API_KEY");
  }
  if (value.EMBEDDING_PROVIDER === "openai" && !value.OPENAI_API_KEY) {
    problems.push("EMBEDDING_PROVIDER=openai needs OPENAI_API_KEY");
  }
  if (value.CHAT_PROVIDER === "grok" && !value.XAI_API_KEY) {
    problems.push("CHAT_PROVIDER=grok needs XAI_API_KEY");
  }
  if (value.CHAT_PROVIDER === "mock" || value.EMBEDDING_PROVIDER === "mock") {
    problems.push("mock providers produce synthetic answers and cannot back production");
  }
  return problems;
}

const configProblems = productionProblems(env);
if (configProblems.length > 0) {
  throw new Error(
    `Refusing to start with NODE_ENV=production:\n${configProblems
      .map((problem) => `  - ${problem}`)
      .join("\n")}`,
  );
}

export const allowedOrigins = env.ALLOWED_ORIGINS.split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

export const officialHosts = env.OFFICIAL_HOSTS.split(",")
  .map((host) => host.trim().toLowerCase())
  .filter(Boolean);

/** True when a host is an official page host or a subdomain of one. */
export function isOfficialHost(host: string): boolean {
  const value = host.toLowerCase();
  return officialHosts.some((candidate) => value === candidate || value.endsWith(`.${candidate}`));
}

function geminiThinkingConfig(
  chatModel: string,
  level: "low" | "high" | undefined,
  budget: number | undefined,
): Pick<AiConfig, "geminiThinkingLevel" | "geminiThinkingBudget"> {
  // Gemini 3.x takes thinkingLevel and rejects/ignores the 2.5 budget shape;
  // default to "low" so the first token is not held back by deep reasoning.
  if (/^gemini-3/i.test(chatModel.trim())) {
    return { geminiThinkingLevel: level ?? "low", geminiThinkingBudget: undefined };
  }
  return { geminiThinkingLevel: level, geminiThinkingBudget: budget };
}

const geminiThinking = geminiThinkingConfig(
  env.GEMINI_CHAT_MODEL,
  env.GEMINI_THINKING_LEVEL,
  env.GEMINI_THINKING_BUDGET,
);

export const aiConfig: AiConfig = {
  chatProvider: env.CHAT_PROVIDER,
  embeddingProvider: env.EMBEDDING_PROVIDER,
  rerankProvider: env.RERANK_PROVIDER,
  flashrankUrl: env.FLASHRANK_URL,
  flashrankTimeoutMs: env.FLASHRANK_TIMEOUT_MS,
  geminiApiKey: geminiApiKeys[0],
  geminiApiKeys,
  geminiBaseUrl: env.GEMINI_BASE_URL,
  geminiChatModel: env.GEMINI_CHAT_MODEL,
  geminiEmbeddingModel: env.GEMINI_EMBEDDING_MODEL,
  geminiThinkingLevel: geminiThinking.geminiThinkingLevel,
  geminiThinkingBudget: geminiThinking.geminiThinkingBudget,
  xaiApiKey: env.XAI_API_KEY,
  xaiBaseUrl: env.XAI_BASE_URL,
  xaiChatModel: env.XAI_CHAT_MODEL,
  openaiApiKey: env.OPENAI_API_KEY,
  openaiBaseUrl: env.OPENAI_BASE_URL,
  openaiChatModel: env.OPENAI_CHAT_MODEL,
  openaiEmbeddingModel: env.OPENAI_EMBEDDING_MODEL,
  e5BaseUrl: env.E5_BASE_URL,
  unslothBaseUrl: env.UNSLOTH_BASE_URL,
  unslothApiKey: env.UNSLOTH_API_KEY,
  unslothChatModel: env.UNSLOTH_CHAT_MODEL,
  unslothReasoningEffort: env.UNSLOTH_REASONING_EFFORT,
  unslothMaxTokens: env.UNSLOTH_MAX_TOKENS,
  unslothJsonSchema: env.UNSLOTH_JSON_SCHEMA,
  embeddingDimensions: env.EMBEDDING_DIMENSIONS,
  chatTimeoutMs: env.LLM_TIMEOUT_MS,
  embeddingTimeoutMs: env.EMBEDDING_TIMEOUT_MS,
};
