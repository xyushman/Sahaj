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

  DATABASE_URL: z.string().default("postgres://sahaj:sahaj@localhost:5432/sahaj"),
  /** Per-process client pool. Keep it small when a pooler fronts Postgres. */
  DATABASE_POOL_MAX: z.coerce.number().int().positive().max(100).default(8),
  REDIS_URL: z.string().default("redis://localhost:6379"),

  SAHAJ_DEV_ALLOW_ANY_KEY: booleanish(true),
  SESSION_SECRET: z.string().default("dev-only-change-me"),
  ADMIN_TOKEN: z.string().default("dev-admin-token"),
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
  GEMINI_CHAT_MODEL: z.string().default("gemini-2.0-flash"),
  GEMINI_EMBEDDING_MODEL: z.string().default("gemini-embedding-001"),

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
  LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(12_000),
  EMBEDDING_TIMEOUT_MS: z.coerce.number().int().positive().default(8_000),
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
  ANSWER_CACHE_ENABLED: booleanish(true),
  ANSWER_CACHE_TTL_SECONDS: z.coerce.number().int().positive().default(300),
  RETRIEVAL_TOP_K: z.coerce.number().int().positive().default(6),
  RETRIEVAL_MIN_SCORE: z.coerce.number().min(0).max(1).default(0.12),
  VERIFIER_STRICT: booleanish(true),
});

export const env = EnvSchema.parse(process.env);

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

export const aiConfig: AiConfig = {
  chatProvider: env.CHAT_PROVIDER,
  embeddingProvider: env.EMBEDDING_PROVIDER,
  rerankProvider: env.RERANK_PROVIDER,
  flashrankUrl: env.FLASHRANK_URL,
  flashrankTimeoutMs: env.FLASHRANK_TIMEOUT_MS,
  geminiApiKey: env.GEMINI_API_KEY,
  geminiChatModel: env.GEMINI_CHAT_MODEL,
  geminiEmbeddingModel: env.GEMINI_EMBEDDING_MODEL,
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
