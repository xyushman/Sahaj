import { describe, expect, it } from "vitest";
import {
  ChatRequestSchema,
  ErrorResponseSchema,
  SessionRequestSchema,
  WidgetConfigSchema,
} from "../src/schemas";
import { DEMO_WIDGET_CONFIG } from "../src/fixtures";

describe("contract schemas", () => {
  it("accepts the demo widget config", () => {
    expect(WidgetConfigSchema.parse(DEMO_WIDGET_CONFIG).apiVersion).toBe("v1");
  });

  it("defaults session language to auto", () => {
    const parsed = SessionRequestSchema.parse({ pageUrl: "https://www.au.bank.in/" });
    expect(parsed.lang).toBe("auto");
  });

  it("rejects a chat message over the 1000 character cap", () => {
    const result = ChatRequestSchema.safeParse({
      sessionId: "0b6f6c2e-3d2a-4f0a-9a1b-2c3d4e5f6a7b",
      message: "x".repeat(1001),
    });
    expect(result.success).toBe(false);
  });

  it("requires the standard error shape fields", () => {
    const result = ErrorResponseSchema.safeParse({ error: "nope", code: "INTERNAL" });
    expect(result.success).toBe(false);
  });
});
