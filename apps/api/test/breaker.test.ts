import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "../src/config";
import {
  allowProviderCall,
  breakerSnapshot,
  breakerStatus,
  recordProviderFailure,
  recordProviderSuccess,
  resetBreaker,
} from "../src/services/breaker";

describe("chat provider circuit breaker", () => {
  beforeEach(() => {
    resetBreaker();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T09:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    resetBreaker();
  });

  it("passes while closed and opens after the configured failures", () => {
    expect(breakerStatus()).toBe("closed");
    for (let i = 0; i < env.LLM_BREAKER_FAILURES - 1; i += 1) recordProviderFailure();
    expect(breakerStatus()).toBe("closed");
    expect(allowProviderCall()).toBe(true);

    recordProviderFailure();
    expect(breakerStatus()).toBe("open");
    expect(allowProviderCall()).toBe(false);
    expect(breakerSnapshot().retryAfterMs).toBe(env.LLM_BREAKER_COOLDOWN_MS);
  });

  it("allows exactly one half-open probe after the cooldown", () => {
    for (let i = 0; i < env.LLM_BREAKER_FAILURES; i += 1) recordProviderFailure();
    vi.setSystemTime(Date.now() + env.LLM_BREAKER_COOLDOWN_MS + 1);

    expect(breakerStatus()).toBe("half_open");
    expect(allowProviderCall()).toBe(true);
    // A second concurrent request is refused while the probe is in flight.
    expect(allowProviderCall()).toBe(false);

    recordProviderSuccess();
    expect(breakerStatus()).toBe("closed");
    expect(allowProviderCall()).toBe(true);
  });

  it("re-opens when the half-open probe fails", () => {
    for (let i = 0; i < env.LLM_BREAKER_FAILURES; i += 1) recordProviderFailure();
    vi.setSystemTime(Date.now() + env.LLM_BREAKER_COOLDOWN_MS + 1);
    expect(allowProviderCall()).toBe(true);

    recordProviderFailure();
    expect(breakerStatus()).toBe("open");
    expect(allowProviderCall()).toBe(false);
  });

  it("resets the failure count on success", () => {
    recordProviderFailure();
    recordProviderFailure();
    recordProviderSuccess();
    expect(breakerSnapshot().failures).toBe(0);
    expect(breakerStatus()).toBe("closed");
  });
});
