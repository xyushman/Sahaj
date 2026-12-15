import { GROUNDED_SYSTEM_PROMPT, buildUserPrompt } from "./prompt";
import type { GenerationRequest, GenerationResult, TokenUsage } from "./types";

/**
 * Token accounting. Providers report usage when the API does; when it does not
 * (or on the mock), we estimate from characters. Every caller can see which it
 * got, because a cost number that hides its basis is not evidence.
 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function estimatePromptTokens(req: GenerationRequest): number {
  return estimateTokens(`${GROUNDED_SYSTEM_PROMPT}\n${buildUserPrompt(req)}`);
}

export function estimateResultUsage(
  req: GenerationRequest,
  result: Pick<GenerationResult, "segments">,
): TokenUsage {
  return {
    inputTokens: estimatePromptTokens(req),
    outputTokens: estimateTokens(result.segments.map((segment) => segment.text).join("\n")),
    source: "estimated",
  };
}
