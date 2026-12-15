import { env } from "../config";

/**
 * In-process circuit breaker for the chat provider.
 *
 * Closed: pass through. After `LLM_BREAKER_FAILURES` consecutive upstream
 * failures the circuit opens and every turn takes the search-only path without
 * calling the model. After the cooldown one half-open probe is allowed; success
 * closes the circuit, failure re-opens it for another cooldown.
 *
 * The breaker is per process. With N replicas each learns independently, which
 * is the correct failure mode: a dead provider opens every replica within the
 * same number of turns, and one replica never blocks another.
 */
export type BreakerStatus = "closed" | "open" | "half_open";

interface State {
  failures: number;
  openedAt: number | null;
  probing: boolean;
}

const state: State = { failures: 0, openedAt: null, probing: false };

export function breakerStatus(now = Date.now()): BreakerStatus {
  if (state.openedAt === null) return "closed";
  if (now - state.openedAt < env.LLM_BREAKER_COOLDOWN_MS) return "open";
  return "half_open";
}

/** True when this request may call the model. Claims the half-open probe. */
export function allowProviderCall(now = Date.now()): boolean {
  const status = breakerStatus(now);
  if (status === "closed") return true;
  if (status === "open") return false;
  if (state.probing) return false;
  state.probing = true;
  return true;
}

export function recordProviderSuccess(): void {
  state.failures = 0;
  state.openedAt = null;
  state.probing = false;
}

export function recordProviderFailure(now = Date.now()): void {
  state.probing = false;
  state.failures += 1;
  if (state.failures >= env.LLM_BREAKER_FAILURES) state.openedAt = now;
}

export function breakerSnapshot(now = Date.now()): {
  status: BreakerStatus;
  failures: number;
  retryAfterMs: number;
} {
  const status = breakerStatus(now);
  return {
    status,
    failures: state.failures,
    retryAfterMs:
      status === "open"
        ? Math.max(0, env.LLM_BREAKER_COOLDOWN_MS - (now - (state.openedAt ?? now)))
        : 0,
  };
}

/** Test hook. Never called by production code. */
export function resetBreaker(): void {
  state.failures = 0;
  state.openedAt = null;
  state.probing = false;
}
