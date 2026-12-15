import type { TokenUsage } from "./types";

/**
 * Public list prices in USD per million tokens. This is a configuration table,
 * not a billing system and not a live quote: hosted prices change, and a model
 * that is missing here produces `costUsd: null` rather than a guessed number.
 * `CHAT_INPUT_USD_PER_MTOK` / `CHAT_OUTPUT_USD_PER_MTOK` override the table for
 * the configured chat model.
 */
export interface TokenPrice {
  inputPerMTok: number;
  outputPerMTok: number;
  source: "list" | "env" | "local";
}

export interface PriceOverrides {
  inputPerMTok?: number;
  outputPerMTok?: number;
}

const LIST_PRICES: Record<string, { input: number; output: number }> = {
  "gemini-2.0-flash": { input: 0.1, output: 0.4 },
  "gemini-2.5-flash": { input: 0.3, output: 2.5 },
  "gemini-2.5-flash-lite": { input: 0.1, output: 0.4 },
  "gpt-4.1-mini": { input: 0.4, output: 1.6 },
  "gpt-4o-mini": { input: 0.15, output: 0.6 },
  "grok-3-mini": { input: 0.3, output: 0.5 },
};

/** A local model has no per-token bill, so its price is a real zero. */
const LOCAL_PROVIDERS = new Set(["mock", "unsloth"]);

export function resolvePrice(
  provider: string,
  model: string,
  overrides: PriceOverrides = {},
): TokenPrice | null {
  if (
    overrides.inputPerMTok !== undefined &&
    overrides.outputPerMTok !== undefined &&
    Number.isFinite(overrides.inputPerMTok) &&
    Number.isFinite(overrides.outputPerMTok)
  ) {
    return {
      inputPerMTok: overrides.inputPerMTok,
      outputPerMTok: overrides.outputPerMTok,
      source: "env",
    };
  }

  if (LOCAL_PROVIDERS.has(provider)) {
    return { inputPerMTok: 0, outputPerMTok: 0, source: "local" };
  }

  const normalized = model.toLowerCase().replace(/^models\//, "");
  const key = Object.keys(LIST_PRICES)
    .sort((a, b) => b.length - a.length)
    .find((candidate) => {
      if (normalized === candidate) return true;
      // A dated snapshot (gpt-4o-mini-2024-07-18) shares the model's price; a
      // different model that happens to share a prefix does not.
      return new RegExp(`^${candidate}-\\d{4}-\\d{2}-\\d{2}$`).test(normalized);
    });
  if (!key) return null;

  const price = LIST_PRICES[key];
  if (!price) return null;
  return { inputPerMTok: price.input, outputPerMTok: price.output, source: "list" };
}

/** Returns null when the model has no known price; zero is a real value. */
export function usageCost(usage: TokenUsage, price: TokenPrice | null): number | null {
  if (!price) return null;
  const dollars =
    (usage.inputTokens * price.inputPerMTok + usage.outputTokens * price.outputPerMTok) / 1_000_000;
  return Math.round(dollars * 1e8) / 1e8;
}

export function formatUsd(value: number | null): string {
  if (value === null) return "unpriced";
  if (value === 0) return "$0.00";
  if (value < 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(2)}`;
}
