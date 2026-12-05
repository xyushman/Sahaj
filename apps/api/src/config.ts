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
  REDIS_URL: z.string().default("redis://localhost:6379"),

  SAHAJ_DEV_ALLOW_ANY_KEY: booleanish(true),
  SESSION_SECRET: z.string().default("dev-only-change-me"),
  ALLOWED_ORIGINS: z.string().default("http://localhost:5173,http://localhost:5174"),

  CHAT_PROVIDER: z.enum(["mock", "gemini", "grok", "openai", "bedrock"]).default("mock"),
  EMBEDDING_PROVIDER: z.enum(["mock", "gemini", "openai", "bedrock"]).default("mock"),
  RERANK_PROVIDER: z.enum(["none", "bedrock", "mock"]).default("none"),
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
});

export const env = EnvSchema.parse(process.env);

export const allowedOrigins = env.ALLOWED_ORIGINS.split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

export const aiConfig: AiConfig = {
  chatProvider: env.CHAT_PROVIDER,
  embeddingProvider: env.EMBEDDING_PROVIDER,
  rerankProvider: env.RERANK_PROVIDER,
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
  embeddingDimensions: env.EMBEDDING_DIMENSIONS,
};
