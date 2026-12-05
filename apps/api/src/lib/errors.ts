import type { ErrorCode } from "@sahaj/types";

export class AppError extends Error {
  readonly statusCode: number;
  readonly code: ErrorCode;
  readonly fields?: Record<string, string>;

  constructor(
    statusCode: number,
    code: ErrorCode,
    message: string,
    fields?: Record<string, string>,
  ) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.fields = fields;
  }
}

export const unauthorized = (message = "Missing or invalid site key") =>
  new AppError(401, "UNAUTHENTICATED", message);

export const forbidden = (message = "Origin is not allowed") =>
  new AppError(403, "FORBIDDEN", message);

export const badRequest = (message: string, fields?: Record<string, string>) =>
  new AppError(400, "BAD_REQUEST", message, fields);

export const upstreamUnavailable = (message: string) =>
  new AppError(503, "UPSTREAM_UNAVAILABLE", message);
