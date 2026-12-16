import type {
  ChatRequest,
  Citation,
  DoneEvent,
  FactChip,
  FeedbackReason,
  Handoff,
  HealthResponse,
  Lang,
  MetaEvent,
  Segment,
  WidgetConfig,
} from "@sahaj/types";

export const API_BASE = ((import.meta.env.VITE_API_BASE as string | undefined) ?? "").replace(
  /\/+$/,
  "",
);

/**
 * The public site key this deployment was built for. It is a publishable
 * identifier, not a secret: it scopes sessions to a set of allowed origins.
 * The demo fallback only works where SAHAJ_DEV_ALLOW_ANY_KEY is on.
 */
export const SITE_KEY = (import.meta.env.VITE_SAHAJ_KEY as string | undefined) ?? "demo-key";

/**
 * The two other surfaces of the same build. Dev runs separate Vite servers;
 * production serves the console at /console/ and the widget at /sahaj-widget.js.
 * VITE_ADMIN_URL / VITE_WIDGET_URL override either link.
 */
export const ADMIN_URL =
  import.meta.env.VITE_ADMIN_URL ?? (import.meta.env.DEV ? "http://localhost:5174" : "/console/");
export const WIDGET_URL =
  import.meta.env.VITE_WIDGET_URL ??
  (import.meta.env.DEV ? "http://localhost:5175" : "/sahaj-widget.js");

export interface SessionInfo {
  sessionId: string;
  token: string;
  expiresIn: number;
  config: WidgetConfig;
}

export interface StreamHandlers {
  onMeta?: (event: MetaEvent) => void;
  onStatus?: (event: { stage: "retrieving" | "generating" | "verifying" }) => void;
  onToken?: (event: { text: string }) => void;
  onSegment?: (event: Segment) => void;
  /** The final pass disagreed with the streamed text; replace it wholesale. */
  onRetract?: (event: {
    segments: Segment[];
    citations: Citation[];
    facts: FactChip[];
    handoff: Handoff | null;
    done: DoneEvent;
  }) => void;
  onFacts?: (event: FactChip[]) => void;
  onCitations?: (event: Citation[]) => void;
  onFollowups?: (event: string[]) => void;
  onHandoff?: (event: Handoff) => void;
  onDone?: (event: DoneEvent) => void;
  onError?: (event: { error: string; code: string; requestId: string }) => void;
}

export async function createSession(lang: "auto" | "en" | "hi" = "auto"): Promise<SessionInfo> {
  const res = await fetch(`${API_BASE}/v1/sessions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-sahaj-key": SITE_KEY,
    },
    body: JSON.stringify({ lang, pageUrl: window.location.href }),
  });

  if (!res.ok) throw new Error(`Session failed (${res.status})`);
  return (await res.json()) as SessionInfo;
}

export async function streamChat(
  session: SessionInfo,
  request: ChatRequest,
  handlers: StreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(`${API_BASE}/v1/chat`, {
    method: "POST",
    signal,
    headers: {
      "content-type": "application/json",
      accept: "text/event-stream",
      "x-session-token": session.token,
      "x-sahaj-key": SITE_KEY,
    },
    body: JSON.stringify(request),
  });

  if (!res.ok) {
    throw new Error(await errorMessage(res));
  }
  if (!res.body) throw new Error("Streaming is not supported by this browser");

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      parseEventBlock(block, handlers);
      boundary = buffer.indexOf("\n\n");
    }
  }

  if (buffer.trim().length > 0) parseEventBlock(buffer, handlers);
}

export async function chatOnce(
  session: SessionInfo,
  request: ChatRequest,
  signal?: AbortSignal,
): Promise<{
  meta: MetaEvent;
  segments: Segment[];
  facts: FactChip[];
  citations: Citation[];
  followups: string[];
  handoff: Handoff | null;
  done: DoneEvent;
}> {
  const res = await fetch(`${API_BASE}/v1/chat?stream=false`, {
    method: "POST",
    signal,
    headers: {
      "content-type": "application/json",
      "x-session-token": session.token,
      "x-sahaj-key": SITE_KEY,
    },
    body: JSON.stringify(request),
  });
  if (!res.ok) throw new Error(await errorMessage(res));
  return res.json();
}

export async function getSources(): Promise<{
  mode?: "snapshot" | "crawl";
  source?: "live" | "archive";
  version: string;
  asOf: string;
  facts: number;
  pages: Array<{
    id: string;
    title: string;
    url: string;
    pageType: "html" | "pdf";
    section: string;
    chunks: number;
    lastVerified: string;
    summary: string;
    status: string;
  }>;
}> {
  const res = await fetch(`${API_BASE}/v1/sources`);
  if (!res.ok) throw new Error(`Sources failed (${res.status})`);
  return res.json();
}

export async function getHealth(): Promise<HealthResponse> {
  const res = await fetch(`${API_BASE}/v1/health`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Health failed (${res.status})`);
  return res.json();
}

export interface SourceChunk {
  id: string;
  heading: string;
  anchor: string;
  text: string;
}

export interface SourceFact {
  id: string;
  product: string;
  attribute: string;
  value: string;
  qualifier: string | null;
}

export interface SourceDetail {
  version: string;
  asOf: string;
  id: string;
  title: string;
  url: string;
  pageType: "html" | "pdf";
  section: string;
  lastVerified: string;
  summary: string;
  status: string;
  chunks: SourceChunk[];
  facts: SourceFact[];
}

export async function getSource(id: string): Promise<SourceDetail> {
  const res = await fetch(`${API_BASE}/v1/sources/${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error(`Source failed (${res.status})`);
  return res.json();
}

export async function sendFeedback(
  session: SessionInfo | null,
  messageId: string,
  rating: 1 | -1,
  reason?: FeedbackReason,
  comment?: string,
): Promise<void> {
  try {
    await fetch(`${API_BASE}/v1/feedback`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(session ? { "x-session-token": session.token } : {}),
      },
      body: JSON.stringify({ messageId, rating, reason, comment }),
      keepalive: true,
    });
  } catch {
    // Feedback is best-effort.
  }
}

function parseEventBlock(block: string, handlers: StreamHandlers): void {
  let event = "message";
  const dataLines: string[] = [];

  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
  }
  if (dataLines.length === 0) return;

  let data: unknown;
  try {
    data = JSON.parse(dataLines.join("\n"));
  } catch {
    return;
  }

  switch (event) {
    case "meta":
      handlers.onMeta?.(data as MetaEvent);
      break;
    case "status":
      handlers.onStatus?.(data as { stage: "retrieving" | "generating" | "verifying" });
      break;
    case "token":
      handlers.onToken?.(data as { text: string });
      break;
    case "segment":
      handlers.onSegment?.(data as Segment);
      break;
    case "retract":
      handlers.onRetract?.(
        data as {
          segments: Segment[];
          citations: Citation[];
          facts: FactChip[];
          handoff: Handoff | null;
          done: DoneEvent;
        },
      );
      break;
    case "facts":
      handlers.onFacts?.(data as FactChip[]);
      break;
    case "citations":
      handlers.onCitations?.(data as Citation[]);
      break;
    case "followups":
      handlers.onFollowups?.(data as string[]);
      break;
    case "handoff":
      handlers.onHandoff?.(data as Handoff);
      break;
    case "done":
      handlers.onDone?.(data as DoneEvent);
      break;
    case "error":
      handlers.onError?.(data as { error: string; code: string; requestId: string });
      break;
  }
}

async function errorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string };
    return body.error ?? `Request failed (${res.status})`;
  } catch {
    return `Request failed (${res.status})`;
  }
}

export function preferredRequestLang(lang: Lang): "auto" | "en" | "hi" {
  if (lang === "hi") return "hi";
  if (lang === "en") return "en";
  return "auto";
}
