import type { ServerResponse } from "node:http";

export function startSse(raw: ServerResponse, origin?: string, requestId?: string): void {
  const headers: Record<string, string> = {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  };

  if (requestId) headers["X-Request-Id"] = requestId;

  if (origin) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Credentials"] = "true";
    headers.Vary = "Origin";
  }

  raw.writeHead(200, headers);
  raw.flushHeaders?.();
}

export function writeSse(raw: ServerResponse, event: string, data: unknown): void {
  raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}
