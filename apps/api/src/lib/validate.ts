import type { z } from "zod";
import { badRequest } from "./errors";

/**
 * Parse with a Zod schema and throw the standard AppError on failure.
 * Returns the schema's *output* type so defaults (e.g. limit=5) are applied.
 */
export function parseOrThrow<S extends z.ZodTypeAny>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (result.success) return result.data as z.output<S>;

  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_";
    fields[key] ??= issue.message;
  }
  throw badRequest("Invalid request", fields);
}
