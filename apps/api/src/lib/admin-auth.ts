import { timingSafeEqual } from "node:crypto";
import type { FastifyRequest } from "fastify";
import { env } from "../config";
import { AppError } from "./errors";

/**
 * One gate for every /v1/admin surface.
 *
 * Development tolerates a *missing* token so a fresh clone can open the
 * console without configuration; a token that is present must still be right.
 * Production never tolerates either.
 */
export function assertAdmin(req: FastifyRequest): void {
  const provided = req.headers["x-admin-token"];
  if (env.NODE_ENV === "development" && provided === undefined) return;
  if (typeof provided !== "string" || provided.length === 0) {
    throw new AppError(401, "UNAUTHENTICATED", "Missing admin token");
  }
  if (!safeEqual(provided, env.ADMIN_TOKEN)) {
    throw new AppError(401, "UNAUTHENTICATED", "Invalid admin token");
  }
}

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
