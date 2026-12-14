import type {
  ChatRequest,
  Citation,
  DoneEvent,
  FactChip,
  FeedbackRequest,
  Handoff,
  Lang,
  MetaEvent,
  Segment,
  WidgetConfig,
} from "@sahaj/types";

export interface SessionInfo {
  sessionId: string;
  token: string;
  expiresIn: number;
  config: WidgetConfig;
}

export interface StreamHandlers {
  onMeta?(event: MetaEvent): void;
  onStatus?(event: { stage: "retrieving" | "generating" | "verifying" }): void;
  onToken?(event: { text: string }): void;
  onSegment?(event: Segment): void;
  onRetract?(event: {
    segments: Segment[];
    citations: Citation[];
    facts: FactChip[];
    handoff: Handoff | null;
    done: DoneEvent;
  }): void;
  onFacts?(event: FactChip[]): void;
  onCitations?(event: Citation[]): void;
  onFollowups?(event: string[]): void;
  onHandoff?(event: Handoff): void;
  onDone?(event: DoneEvent): void;
  onError?(event: { error: string; code: string; requestId: string }): void;
}

const FALLBACK_CONFIG: WidgetConfig = {
  version: 1,
  apiVersion: "v1",
  brand: { primary: "#D21F26", logo: "", name: "Sahaj" },
  placement: { position: "bottom-right", offset: { x: 20, y: 20 }, launcher: "bubble" },
  languages: ["en", "hi", "hinglish"],
  voice: { input: false, output: false },
  suggestedQuestions: {
    en: [
      "Which savings account suits me?",
      "Documents needed to open an account",
      "Latest schedule of charges",
    ],
    hi: ["मेरे लिए कौन सा बचत खाता सही है?", "खाता खोलने के लिए क्या दस्तावेज़ चाहिए?"],
    hinglish: ["Mere liye kaunsa savings account sahi hai?", "Account kholne ke liye kya chahiye?"],
  },
  journeys: [],
  disclaimers: {
    general_info:
      "General information from the AU Bank website — not personalised financial advice.",
  },
  flags: {},
};

export { FALLBACK_CONFIG };

export async function getWidgetConfig(apiBase: string): Promise<WidgetConfig> {
  try {
    const res = await fetch(`${apiBase}/v1/widget/config`, {
      headers: { accept: "application/json" },
    });
    if (!res.ok) return FALLBACK_CONFIG;
    return (await res.json()) as WidgetConfig;
  } catch {
    return FALLBACK_CONFIG;
  }
}

export async function createSession(
  apiBase: string,
  siteKey: string,
  lang: Lang | "auto",
  pageUrl: string,
): Promise<SessionInfo> {
  const res = await fetch(`${apiBase}/v1/sessions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      "x-sahaj-key": siteKey,
    },
    body: JSON.stringify({ lang, pageUrl }),
  });

  if (!res.ok) {
    throw new Error(`Could not start a session (HTTP ${res.status})`);
  }

  return (await res.json()) as SessionInfo;
}

export async function streamChat(
  apiBase: string,
  token: string,
  body: ChatRequest,
  handlers: StreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(`${apiBase}/v1/chat`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "text/event-stream",
      "x-session-token": token,
    },
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok || !res.body) {
    throw new Error(`Chat request failed (HTTP ${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      dispatch(frame, handlers);
      boundary = buffer.indexOf("\n\n");
    }
  }

  if (buffer.trim().length > 0) dispatch(buffer, handlers);
}

function dispatch(frame: string, handlers: StreamHandlers): void {
  let event = "message";
  const dataLines: string[] = [];

  for (const rawLine of frame.split("\n")) {
    const line = rawLine.replace(/\r$/, "");
    if (line.startsWith("event:")) {
      event = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).replace(/^ /, ""));
    }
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

export async function sendFeedback(apiBase: string, body: FeedbackRequest): Promise<void> {
  try {
    await fetch(`${apiBase}/v1/feedback`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      keepalive: true,
    });
  } catch {
    // Feedback is best-effort; never block the conversation on it.
  }
}
