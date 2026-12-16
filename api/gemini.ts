import type { IncomingMessage, ServerResponse } from "node:http";

/**
 * Server-to-server relay for the Gemini REST API.
 *
 * Some hosts run in regions Google blocks with `400 User location is not
 * supported for the API use`. Point `GEMINI_BASE_URL` at this function
 * (`https://<vercel-host>/api/gemini`) to execute the call from Vercel's
 * `iad1` region instead.
 *
 * The caller's key travels in `x-goog-api-key` and is forwarded as-is; this
 * function stores no credentials. The target Gemini method travels in
 * `x-sahaj-gemini-path` (the Vercel rewrite strips the URL suffix). Only model
 * generation and embedding methods are forwarded, so it cannot be used as an
 * open Google proxy.
 */
const UPSTREAM_BASE = "https://generativelanguage.googleapis.com/v1beta";
const ROUTE_PREFIX = "/api/gemini/";
const ALLOWED_PATH =
  /^models\/[A-Za-z0-9._-]+:(?:generateContent|streamGenerateContent|embedContent|batchEmbedContents)$/;
const MAX_BODY_BYTES = 2 * 1024 * 1024;

export const config = { api: { bodyParser: false } };

type RelayRequest = IncomingMessage & { body?: unknown };

export default async function handler(req: RelayRequest, res: ServerResponse): Promise<void> {
  if (req.method !== "POST") {
    sendJson(res, 405, { error: { message: "Method not allowed" } });
    return;
  }

  const target = resolveTarget(req);
  if (!target) {
    sendJson(res, 404, { error: { message: "Unsupported Gemini endpoint" } });
    return;
  }

  const rawKey = req.headers["x-goog-api-key"];
  const apiKey = (Array.isArray(rawKey) ? rawKey[0] : rawKey)?.trim();
  if (!apiKey) {
    sendJson(res, 401, { error: { message: "Missing x-goog-api-key" } });
    return;
  }

  const contentType = req.headers["content-type"];
  if (typeof contentType !== "string" || !contentType.toLowerCase().includes("application/json")) {
    sendJson(res, 415, { error: { message: "Expected application/json" } });
    return;
  }

  const body = await readBody(req);
  if (body === null) {
    sendJson(res, 413, { error: { message: "Request body too large" } });
    return;
  }

  const upstreamUrl = new URL(`${UPSTREAM_BASE}/${target.path}`);
  if (target.searchParams.get("alt") === "sse") upstreamUrl.searchParams.set("alt", "sse");

  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: typeof req.headers.accept === "string" ? req.headers.accept : "application/json",
        "x-goog-api-key": apiKey,
      },
      body: new Uint8Array(body),
      signal: AbortSignal.timeout(55_000),
    });
  } catch (error) {
    const detail = error instanceof Error ? error.name : "unknown";
    sendJson(res, 502, { error: { message: `Gemini relay failed: ${detail}` } });
    return;
  }

  res.statusCode = upstream.status;
  res.setHeader("content-type", upstream.headers.get("content-type") ?? "application/json");
  res.setHeader("cache-control", "no-store");
  if (res.flushHeaders) res.flushHeaders();

  if (!upstream.body) {
    res.end();
    return;
  }

  const reader = upstream.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.length > 0 && !res.write(Buffer.from(value))) {
        await waitForDrain(res);
      }
    }
  } catch {
    // Client or upstream disconnected mid-stream; closing is the only safe end.
  } finally {
    reader.releaseLock();
    if (!res.writableEnded) res.end();
  }
}

function resolveTarget(req: RelayRequest): { path: string; searchParams: URLSearchParams } | null {
  const header = req.headers["x-sahaj-gemini-path"];
  const headerValue = (Array.isArray(header) ? header[0] : header)?.trim();
  if (headerValue) {
    const [rawPath, rawQuery = ""] = headerValue.replace(/^\/+/, "").split("?", 2);
    if (!rawPath || !ALLOWED_PATH.test(rawPath)) return null;
    return { path: rawPath, searchParams: new URLSearchParams(rawQuery) };
  }

  const url = new URL(req.url ?? "/", "http://relay.local");
  if (!url.pathname.startsWith(ROUTE_PREFIX)) return null;
  const rawPath = url.pathname.slice(ROUTE_PREFIX.length);
  if (!ALLOWED_PATH.test(rawPath)) return null;
  return { path: rawPath, searchParams: url.searchParams };
}

async function readBody(req: RelayRequest): Promise<Buffer | null> {
  const preParsed = req.body;
  if (Buffer.isBuffer(preParsed)) return preParsed.length > MAX_BODY_BYTES ? null : preParsed;
  if (typeof preParsed === "string") {
    const buffer = Buffer.from(preParsed);
    return buffer.length > MAX_BODY_BYTES ? null : buffer;
  }
  if (preParsed !== undefined) {
    const buffer = Buffer.from(JSON.stringify(preParsed));
    return buffer.length > MAX_BODY_BYTES ? null : buffer;
  }

  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

function waitForDrain(res: ServerResponse): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      res.off("drain", done);
      res.off("close", done);
      res.off("error", done);
      resolve();
    };
    res.on("drain", done);
    res.on("close", done);
    res.on("error", done);
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  if (res.writableEnded) return;
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(payload));
}
