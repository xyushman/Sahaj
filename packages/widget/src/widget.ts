import { LitElement, css, html, nothing } from "lit";
import type { PropertyValues, TemplateResult } from "lit";
import type {
  Citation,
  DoneEvent,
  FactChip,
  FeedbackReason,
  Handoff,
  Intent,
  Lang,
  Verdict,
  WidgetConfig,
} from "@sahaj/types";
import {
  FALLBACK_CONFIG,
  createSession,
  getWidgetConfig,
  sendFeedback,
  streamChat,
  type SessionInfo,
} from "./api";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  pending: boolean;
  messageId?: string;
  lang?: Lang;
  intent?: Intent;
  facts: FactChip[];
  citations: Citation[];
  followups: string[];
  handoff: Handoff | null;
  verdict?: Verdict;
  confidence?: number;
  verification?: DoneEvent["verification"];
  disclaimer?: "general_info" | "none";
  feedback?: "up" | "down" | "sent";
  error?: string;
}

const FEEDBACK_REASONS: Array<{ value: FeedbackReason; label: string }> = [
  { value: "wrong", label: "Wrong" },
  { value: "outdated", label: "Outdated" },
  { value: "unclear", label: "Unclear" },
  { value: "other", label: "Other" },
];

const LANGUAGE_LABELS: Record<Lang, string> = {
  en: "English",
  hi: "हिन्दी",
  hinglish: "Hinglish",
};

/**
 * <sahaj-widget api-base="http://localhost:8080" site-key="dev-site-key">
 *
 * Shadow-DOM isolated assistant. Drop the built `sahaj-widget.js` onto any page
 * with those two attributes. No global CSS leaks either way.
 */
export class SahajWidget extends LitElement {
  static properties = {
    apiBase: { type: String, attribute: "api-base" },
    siteKey: { type: String, attribute: "site-key" },
    lang: { type: String },
    /** Landing pages can open the panel on load instead of waiting for a click. */
    autoOpen: { type: Boolean, attribute: "auto-open" },
    open: { type: Boolean, state: true },
    messages: { state: true },
    input: { state: true },
    sending: { state: true },
    status: { state: true },
    config: { state: true },
    session: { state: true },
    listening: { state: true },
    inputMode: { state: true },
    speakingId: { state: true },
    voiceError: { state: true },
  };

  apiBase = "http://localhost:8080";
  siteKey = "dev-site-key";
  lang: Lang = "en";

  autoOpen = false;
  open = false;
  messages: ChatMessage[] = [];
  input = "";
  sending = false;
  status: "" | "retrieving" | "generating" | "verifying" = "";
  config: WidgetConfig = FALLBACK_CONFIG;
  session: SessionInfo | null = null;
  listening = false;
  inputMode: "text" | "voice" = "text";
  speakingId = "";
  voiceError = "";
  private sessionExpiresAt = 0;
  private recognition: SpeechRecognitionLike | null = null;

  static styles = css`
    :host {
      --brand: #d21f26;
      --brand-ink: #ffffff;
      --ink: #14171c;
      --muted: #5f6773;
      --line: #e5e7eb;
      --surface: #ffffff;
      --surface-2: #f6f7f9;
      --good: #157347;
      --warn: #946200;
      --danger: #ad151b;
      position: fixed;
      right: 20px;
      bottom: 20px;
      z-index: 2147483000;
      font-family:
        "Inter",
        system-ui,
        -apple-system,
        "Segoe UI",
        sans-serif;
      color: var(--ink);
      line-height: 1.5;
    }

    * {
      box-sizing: border-box;
    }

    *:focus-visible {
      outline: 2px solid var(--brand);
      outline-offset: 2px;
    }

    .launcher {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      border: 0;
      border-radius: 999px;
      padding: 14px 20px;
      background: var(--brand);
      color: var(--brand-ink);
      font: inherit;
      font-weight: 600;
      cursor: pointer;
      box-shadow: 0 14px 40px rgba(173, 21, 27, 0.28);
      transition:
        transform 160ms ease,
        box-shadow 160ms ease;
    }

    .launcher:hover {
      transform: translateY(-2px);
      box-shadow: 0 18px 48px rgba(173, 21, 27, 0.34);
    }

    .launcher:focus-visible,
    .icon-button:focus-visible,
    .send:focus-visible,
    .chip:focus-visible,
    .citation:focus-visible {
      outline: 2px solid #d21f26;
      outline-offset: 2px;
    }

    .launcher svg {
      width: 20px;
      height: 20px;
    }

    .panel {
      display: flex;
      flex-direction: column;
      width: 388px;
      height: min(620px, calc(100vh - 56px));
      background: var(--surface);
      border-radius: 20px;
      border: 1px solid var(--line);
      box-shadow: 0 28px 80px rgba(35, 16, 52, 0.28);
      overflow: hidden;
      animation: rise 180ms ease-out;
    }

    @keyframes rise {
      from {
        opacity: 0;
        transform: translateY(10px) scale(0.985);
      }
      to {
        opacity: 1;
        transform: translateY(0) scale(1);
      }
    }

    .panel-head {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 14px 14px 14px 18px;
      background: linear-gradient(135deg, var(--brand), #ad151b);
      color: var(--brand-ink);
    }

    .mark {
      width: 36px;
      height: 36px;
      display: grid;
      place-items: center;
      border-radius: 12px;
      background: rgba(255, 255, 255, 0.16);
      font-weight: 700;
      font-size: 18px;
    }

    .titles {
      flex: 1;
      min-width: 0;
    }

    .titles strong {
      display: block;
      font-size: 15px;
      letter-spacing: 0.01em;
    }

    .titles span {
      display: block;
      font-size: 12px;
    }

    select {
      appearance: none;
      border: 1px solid rgba(255, 255, 255, 0.32);
      background: rgba(255, 255, 255, 0.14);
      color: var(--brand-ink);
      border-radius: 9px;
      padding: 6px 9px;
      font: inherit;
      font-size: 12px;
      cursor: pointer;
    }

    select option {
      color: #14171c;
      background: #ffffff;
    }

    .icon-button {
      border: 0;
      background: rgba(255, 255, 255, 0.12);
      color: var(--brand-ink);
      width: 32px;
      height: 32px;
      border-radius: 9px;
      display: grid;
      place-items: center;
      cursor: pointer;
    }

    .icon-button:hover {
      background: rgba(255, 255, 255, 0.22);
    }

    .messages {
      flex: 1;
      overflow-y: auto;
      padding: 18px 16px 8px;
      background:
        radial-gradient(circle at 100% 0%, rgba(210, 31, 38, 0.04), transparent 45%), var(--surface);
      scroll-behavior: smooth;
    }

    .row {
      display: flex;
      margin-bottom: 14px;
    }

    .row.user {
      justify-content: flex-end;
    }

    .bubble {
      max-width: 86%;
      padding: 11px 13px;
      border-radius: 15px;
      font-size: 13.5px;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }

    .user .bubble {
      background: var(--brand);
      color: var(--brand-ink);
      border-bottom-right-radius: 5px;
    }

    .assistant .bubble {
      background: var(--surface-2);
      border: 1px solid var(--line);
      border-bottom-left-radius: 5px;
    }

    .bubble.error {
      border-color: #f0c3bf;
      background: #fdf3f2;
      color: var(--danger);
    }

    .assistantmeta {
      display: flex;
      align-items: center;
      gap: 6px;
      margin: 0 0 6px 2px;
      min-height: 18px;
      font-size: 10px;
      color: var(--muted);
    }

    .assistantwrap {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      width: 100%;
      min-width: 0;
    }

    .skeleton {
      display: grid;
      gap: 7px;
      width: 72%;
      padding: 13px;
      border: 1px solid var(--line);
      border-radius: 15px;
      border-bottom-left-radius: 5px;
      background: var(--surface-2);
    }

    .skeleton span {
      height: 8px;
      border-radius: 99px;
      background: linear-gradient(90deg, #eef0f3, #f8f9fa, #eef0f3);
      background-size: 200% 100%;
      animation: shimmer 1.3s ease-in-out infinite;
    }

    .skeleton span:last-child {
      width: 58%;
    }

    @keyframes shimmer {
      from {
        background-position: 120% 0;
      }
      to {
        background-position: -80% 0;
      }
    }

    .verdict {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 7px;
      border-radius: 999px;
      border: 1px solid transparent;
      font-size: 9.5px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
    }

    .verdict::before {
      content: "";
      width: 5px;
      height: 5px;
      border-radius: 999px;
      background: currentColor;
    }

    .verdict--answered {
      color: #12704a;
      background: #e8f7ef;
      border-color: #c4e9d6;
    }

    .verdict--cannot_find,
    .verdict--search_only {
      color: #9a5b06;
      background: #fdf3e2;
      border-color: #f0dcb8;
    }

    .verdict--refused,
    .verdict--handoff,
    .verdict--error {
      color: #5f6773;
      background: #f6f7f9;
      border-color: #e5e7eb;
    }

    .assistantmeta em {
      font-style: normal;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      font-size: 9px;
    }

    .factchips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin: -4px 0 10px;
    }

    .factchip {
      display: inline-flex;
      align-items: baseline;
      gap: 6px;
      padding: 5px 9px;
      border: 1px solid #e5e7eb;
      border-radius: 8px;
      background: #fafbfc;
    }

    .factchip span {
      font-size: 9px;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: #6b7280;
    }

    .factchip strong {
      font-size: 11.5px;
      font-weight: 700;
      color: #14171c;
    }

    .verifybar {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px 10px;
      margin: -4px 0 10px;
      padding: 6px 9px;
      border: 1px solid #d9ecdf;
      border-radius: 8px;
      background: #f3fbf6;
      font-size: 10px;
      color: #356b50;
    }

    .verifybar svg {
      width: 12px;
      height: 12px;
      flex: none;
    }

    .verifybar .is-warn {
      color: #9a5b06;
      font-weight: 600;
    }

    .status {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      color: var(--muted);
      font-size: 12px;
      padding: 4px 2px 10px;
    }

    .dot {
      width: 7px;
      height: 7px;
      border-radius: 999px;
      background: var(--brand);
      animation: pulse 1s infinite ease-in-out;
    }

    .dot:nth-child(2) {
      animation-delay: 120ms;
    }

    .dot:nth-child(3) {
      animation-delay: 240ms;
    }

    @keyframes pulse {
      0%,
      100% {
        opacity: 0.25;
        transform: translateY(0);
      }
      50% {
        opacity: 1;
        transform: translateY(-2px);
      }
    }

    .citations {
      margin: 2px 0 12px 0;
      display: grid;
      gap: 8px;
    }

    .citations-label {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--muted);
      padding-left: 2px;
    }

    .citation {
      display: block;
      text-decoration: none;
      color: inherit;
      border: 1px solid var(--line);
      border-radius: 12px;
      padding: 10px 12px;
      background: #ffffff;
      transition:
        border-color 140ms ease,
        transform 140ms ease;
    }

    .citation:hover {
      border-color: #d2d6dc;
      transform: translateY(-1px);
    }

    .citation-title {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 12.5px;
      font-weight: 600;
      color: #14171c;
    }

    .badge {
      font-size: 9.5px;
      font-weight: 700;
      letter-spacing: 0.05em;
      padding: 1px 5px;
      border-radius: 5px;
      background: #fdf3f3;
      color: #ad151b;
      text-transform: uppercase;
    }

    .badge.pdf {
      background: #fdecec;
      color: #b3261e;
    }

    .citation-snippet {
      margin-top: 3px;
      font-size: 11.5px;
      color: var(--muted);
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }

    .citation-meta {
      margin-top: 6px;
      font-size: 10.5px;
      color: #6b7280;
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }

    .handoff {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      margin: 0 0 12px 0;
      padding: 9px 12px;
      border-radius: 10px;
      background: #f6f7f9;
      color: #363d47;
      border: 1px solid #e5e7eb;
      font-size: 12.5px;
      font-weight: 600;
      text-decoration: none;
    }

    .handoff:hover {
      background: #f6f7f9;
    }

    .followups {
      display: flex;
      flex-wrap: wrap;
      gap: 7px;
      margin: 0 0 12px 0;
    }

    .chip {
      border: 1px solid #e5e7eb;
      background: #ffffff;
      color: #14171c;
      border-radius: 999px;
      padding: 6px 11px;
      font: inherit;
      font-size: 11.5px;
      cursor: pointer;
    }

    .chip:hover {
      background: #f8f9fa;
    }

    .feedback {
      display: flex;
      align-items: center;
      gap: 6px;
      margin: -6px 0 14px 2px;
      font-size: 11.5px;
      color: var(--muted);
    }

    .feedback button {
      border: 1px solid var(--line);
      background: #ffffff;
      border-radius: 8px;
      padding: 3px 8px;
      cursor: pointer;
      font-size: 12px;
      line-height: 1.4;
    }

    .feedback button.active {
      border-color: #d2d6dc;
      background: #fafbfc;
    }

    .welcome {
      padding: 6px 4px 10px;
    }

    .welcome h2 {
      margin: 4px 0 6px;
      font-size: 19px;
      letter-spacing: -0.01em;
      color: #14171c;
    }

    .welcome p {
      margin: 0 0 16px;
      font-size: 12.5px;
      color: var(--muted);
    }

    .trustlist {
      display: grid;
      gap: 7px;
      margin: 0 0 16px;
      padding: 0;
      list-style: none;
    }

    .trustlist li {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      font-size: 11.5px;
      color: #363d47;
    }

    .trustlist svg {
      width: 13px;
      height: 13px;
      margin-top: 2px;
      flex: none;
      color: #1c7c54;
    }

    .sources-note {
      margin: -6px 0 12px 2px;
      font-size: 10px;
      color: #6b7280;
    }

    .welcome .chip {
      text-align: left;
      border-radius: 11px;
      padding: 9px 12px;
      background: var(--surface-2);
    }

    .suggestions {
      display: grid;
      gap: 8px;
    }

    footer {
      border-top: 1px solid var(--line);
      padding: 10px 12px 12px;
      background: #ffffff;
    }

    form {
      display: flex;
      gap: 8px;
      align-items: flex-end;
    }

    textarea {
      flex: 1;
      resize: none;
      border: 1px solid #d2d6dc;
      border-radius: 12px;
      padding: 10px 12px;
      font: inherit;
      font-size: 13px;
      line-height: 1.4;
      max-height: 96px;
      min-height: 42px;
      color: var(--ink);
      background: #ffffff;
    }

    textarea:focus {
      outline: none;
      border-color: #d21f26;
      box-shadow: 0 0 0 3px rgba(210, 31, 38, 0.16);
    }

    .send {
      border: 0;
      background: var(--brand);
      color: var(--brand-ink);
      border-radius: 12px;
      width: 42px;
      height: 42px;
      display: grid;
      place-items: center;
      cursor: pointer;
      flex: none;
    }

    .send:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }

    .send svg {
      width: 18px;
      height: 18px;
    }

    .mic {
      border: 1px solid #d2d6dc;
      background: #ffffff;
      color: #5f6773;
      border-radius: 12px;
      width: 42px;
      height: 42px;
      display: grid;
      place-items: center;
      cursor: pointer;
      flex: none;
    }

    .mic:hover {
      border-color: #aeb4bd;
      color: #14171c;
    }

    .mic.is-listening {
      border-color: #efc4c6;
      background: #fdf3f3;
      color: #ad151b;
    }

    .mic svg {
      width: 18px;
      height: 18px;
    }

    .voiceerror {
      margin: 0 0 8px;
      padding: 6px 8px;
      border: 1px solid #f0dcb8;
      border-radius: 8px;
      background: #fdf8ee;
      color: #7a4a05;
      font-size: 11px;
    }

    .listen {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      border: 1px solid #e5e7eb;
      background: #ffffff;
      color: #5f6773;
      border-radius: 999px;
      padding: 2px 7px;
      margin-left: auto;
      font: inherit;
      font-size: 10px;
      cursor: pointer;
    }

    .listen:hover {
      border-color: #cfd3d9;
      color: #14171c;
    }

    .listen svg {
      width: 11px;
      height: 11px;
    }

    .listen.is-speaking {
      border-color: #efc4c6;
      background: #fdf3f3;
      color: #ad151b;
    }

    .hint {
      margin-top: 6px;
      font-size: 10.5px;
      color: #6b7280;
      display: flex;
      justify-content: space-between;
      gap: 10px;
    }

    .hint span:last-child {
      text-align: right;
    }

    @media (max-width: 480px) {
      :host {
        right: 12px;
        bottom: 12px;
        left: 12px;
      }

      .panel {
        width: 100%;
        height: min(78vh, 620px);
      }

      .launcher {
        margin-left: auto;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      * {
        animation: none !important;
        transition: none !important;
      }
    }
  `;

  connectedCallback(): void {
    super.connectedCallback();
    if (this.autoOpen && !this.open) this.open = true;
    void this.loadConfig();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.recognition?.stop();
    this.recognition = null;
    this.listening = false;
    this.stopSpeaking();
  }

  updated(changed: PropertyValues<this>): void {
    if (changed.has("config")) {
      this.style.setProperty("--brand", this.config.brand.primary);
    }

    if (changed.has("messages") || changed.has("status")) {
      const region = this.renderRoot.querySelector<HTMLElement>(".messages");
      region?.scrollTo({ top: region.scrollHeight });
    }

    // A dialog that opens without focus lands the next Tab behind the panel;
    // closing returns the reader to the launcher they came from.
    if (changed.has("open")) {
      if (this.open) {
        this.renderRoot.querySelector<HTMLTextAreaElement>("footer textarea")?.focus();
      } else {
        this.stopVoice();
        this.stopSpeaking();
        this.renderRoot.querySelector<HTMLButtonElement>(".launcher")?.focus();
      }
    }
  }

  private async loadConfig(): Promise<void> {
    const config = await getWidgetConfig(this.apiBase);
    this.config = config;
    if (!config.languages.includes(this.lang) && config.languages[0]) {
      this.lang = config.languages[0];
    }
  }

  private async ensureSession(force = false): Promise<SessionInfo> {
    const fresh = this.session && Date.now() < this.sessionExpiresAt;
    if (!force && fresh && this.session) return this.session;

    const session = await createSession(
      this.apiBase,
      this.siteKey,
      this.lang,
      typeof location !== "undefined" ? location.href : "https://www.au.bank.in/",
    );

    this.session = session;
    this.sessionExpiresAt = Date.now() + Math.max(30, session.expiresIn - 30) * 1000;
    if (session.config) this.config = session.config;
    return session;
  }

  private async send(textOverride?: string): Promise<void> {
    const text = (textOverride ?? this.input).trim();
    if (!text || this.sending) return;

    const mode = textOverride === undefined ? this.inputMode : "text";
    this.stopVoice();
    this.stopSpeaking();
    this.input = "";
    this.inputMode = "text";
    this.sending = true;
    this.status = "retrieving";

    const userId = newId();
    const assistantId = newId();

    this.messages = [
      ...this.messages,
      {
        id: userId,
        role: "user",
        text,
        pending: false,
        facts: [],
        citations: [],
        followups: [],
        handoff: null,
      },
      {
        id: assistantId,
        role: "assistant",
        text: "",
        pending: true,
        facts: [],
        citations: [],
        followups: [],
        handoff: null,
      },
    ];

    let committed = "";
    let streamed = "";
    let attempt = 0;

    const run = async (): Promise<void> => {
      const session = await this.ensureSession(attempt > 0);
      await streamChat(
        this.apiBase,
        session.token,
        {
          sessionId: session.sessionId,
          message: text,
          lang: this.lang,
          inputMode: mode,
          clientContext: {
            pageUrl: typeof location !== "undefined" ? location.href : "https://www.au.bank.in/",
            locale: typeof navigator !== "undefined" ? navigator.language : "en-IN",
          },
        },
        {
          onMeta: (meta) => {
            this.patch(assistantId, {
              messageId: meta.messageId,
              lang: meta.lang,
              intent: meta.intent,
            });
          },
          onStatus: (event) => {
            this.status = event.stage;
          },
          onToken: (event) => {
            if (streamed.length === 0 && committed.length > 0) streamed = "\n\n";
            streamed += event.text;
            this.patch(assistantId, { text: committed + streamed });
          },
          onSegment: (segment) => {
            committed = committed.length > 0 ? `${committed}\n\n${segment.text}` : segment.text;
            streamed = "";
            this.patch(assistantId, { text: committed });
          },
          onRetract: ({ segments, citations, facts, handoff, done }) => {
            committed = segments.map((segment) => segment.text).join("\n\n");
            streamed = "";
            this.patch(assistantId, {
              text: committed,
              citations,
              facts,
              handoff,
              verdict: done.verdict,
            });
          },
          onFacts: (facts) => {
            this.patch(assistantId, { facts });
          },
          onCitations: (citations) => {
            this.patch(assistantId, { citations });
          },
          onFollowups: (followups) => {
            this.patch(assistantId, { followups });
          },
          onHandoff: (handoff) => {
            this.patch(assistantId, { handoff });
          },
          onDone: (done: DoneEvent) => {
            this.patch(assistantId, {
              pending: false,
              verdict: done.verdict,
              confidence: done.confidence,
              verification: done.verification,
              disclaimer: done.disclaimer,
            });
          },
          onError: (event) => {
            this.patch(assistantId, {
              pending: false,
              verdict: "error",
              error: event.error,
              text: event.error,
            });
          },
        },
      );
    };

    try {
      try {
        await run();
      } catch (error) {
        const message = error instanceof Error ? error.message : "Request failed";
        if (message.includes("401") && attempt === 0) {
          attempt += 1;
          await run();
        } else {
          throw error;
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Something went wrong";
      this.patch(assistantId, {
        pending: false,
        verdict: "error",
        error: `I couldn't reach the assistant. ${message}`,
        text: `I couldn't reach the assistant. Please try again in a moment.`,
      });
    } finally {
      this.sending = false;
      this.status = "";
      this.patch(assistantId, { pending: false });
    }
  }

  private patch(id: string, changes: Partial<ChatMessage>): void {
    this.messages = this.messages.map((message) =>
      message.id === id ? { ...message, ...changes } : message,
    );
  }

  private async rate(message: ChatMessage, rating: 1 | -1, reason?: FeedbackReason): Promise<void> {
    if (!message.messageId) return;

    if (rating === -1 && !reason) {
      this.patch(message.id, { feedback: "down" });
      return;
    }

    await sendFeedback(this.apiBase, {
      messageId: message.messageId,
      rating,
      ...(reason ? { reason } : {}),
      comment: "",
    });

    this.patch(message.id, { feedback: "sent" });
  }

  private startVoice(): void {
    const ctor =
      (window as unknown as { SpeechRecognition?: SpeechRecognitionCtor }).SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: SpeechRecognitionCtor })
        .webkitSpeechRecognition;
    if (!ctor) {
      this.voiceError =
        "This browser does not expose the Web Speech API. Chrome and Edge do; you can still type.";
      return;
    }
    this.stopSpeaking();
    this.stopVoice();
    const recognition = new ctor();
    recognition.lang = this.lang === "hi" ? "hi-IN" : "en-IN";
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.onresult = (event) => {
      if (this.recognition !== recognition) return;
      const transcript = Array.from(event.results)
        .map((result) => result[0]?.transcript ?? "")
        .join(" ")
        .trim();
      if (transcript) {
        this.input = transcript;
        this.inputMode = "voice";
        this.voiceError = "";
      }
    };
    recognition.onerror = (event) => {
      if (this.recognition !== recognition) return;
      this.listening = false;
      const code = event.error;
      this.voiceError =
        code === "not-allowed" || code === "service-not-allowed"
          ? "Microphone permission was denied. Allow it or type instead."
          : code === "no-speech"
            ? "No speech heard. Try again or type instead."
            : "Voice input stopped. Check the microphone or type instead.";
    };
    recognition.onend = () => {
      if (this.recognition !== recognition) return;
      this.recognition = null;
      this.listening = false;
      if (this.open) {
        this.renderRoot.querySelector<HTMLTextAreaElement>("footer textarea")?.focus();
      }
    };
    this.recognition = recognition;
    this.voiceError = "";
    this.listening = true;
    try {
      recognition.start();
    } catch {
      this.listening = false;
      this.recognition = null;
      this.voiceError = "Voice input could not start. Type instead.";
    }
  }

  private stopVoice(): void {
    const recognition = this.recognition;
    this.recognition = null;
    this.listening = false;
    recognition?.stop();
  }

  private speak(message: ChatMessage): void {
    if (typeof speechSynthesis === "undefined" || typeof SpeechSynthesisUtterance === "undefined") {
      this.voiceError = "This browser does not support speech output.";
      return;
    }
    if (this.speakingId === message.id) {
      this.stopSpeaking();
      return;
    }
    this.stopVoice();
    speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(message.text);
    const locale = message.lang === "hi" ? "hi-IN" : "en-IN";
    utterance.lang = locale;
    const voice = speechSynthesis
      .getVoices()
      .find((candidate) => candidate.lang.toLowerCase().startsWith(locale.slice(0, 2)));
    if (voice) utterance.voice = voice;
    utterance.onend = () => {
      if (this.speakingId === message.id) this.speakingId = "";
    };
    utterance.onerror = () => {
      if (this.speakingId === message.id) this.speakingId = "";
      this.voiceError = "Speech output stopped. You can keep reading instead.";
    };
    this.voiceError = "";
    this.speakingId = message.id;
    speechSynthesis.speak(utterance);
  }

  private stopSpeaking(): void {
    this.speakingId = "";
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
  }

  private onSubmit(event: Event): void {
    event.preventDefault();
    void this.send();
  }

  private onKeydown(event: KeyboardEvent): void {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void this.send();
    }
  }

  /** Escape closes the panel; focus returns to the launcher in updated(). */
  private onPanelKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    this.open = false;
  }

  private suggestions(): string[] {
    const forLang = this.config.suggestedQuestions[this.lang];
    if (forLang && forLang.length > 0) return forLang;
    return this.config.suggestedQuestions.en ?? [];
  }

  private renderCitation(citation: Citation): TemplateResult {
    return html`
      <a class="citation" href=${citation.url} target="_blank" rel="noopener noreferrer">
        <span class="citation-title">
          ${citation.title}
          <span class="badge ${citation.pageType}">${citation.pageType}</span>
        </span>
        <span class="citation-snippet">${citation.snippet}</span>
        <span class="citation-meta">
          <span>${hostOf(citation.url)}</span>
          <span>Verified ${formatDate(citation.lastVerified)}</span>
        </span>
      </a>
    `;
  }

  private renderAssistant(message: ChatMessage): TemplateResult {
    const eligibleForFeedback =
      message.verdict === "answered" ||
      message.verdict === "cannot_find" ||
      message.verdict === "handoff";

    return html`
      ${
        message.facts.length > 0
          ? html`
              <div class="factchips">
                ${message.facts.map(
                  (fact) => html`
                    <div class="factchip" title=${fact.detail ?? fact.label}>
                      <span>${fact.label}</span>
                      <strong>${fact.value}</strong>
                    </div>
                  `,
                )}
              </div>
            `
          : nothing
      }
      ${
        message.verification && message.verdict === "answered"
          ? html`
              <div class="verifybar">
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M12 3 5 6v5.2c0 4.2 2.9 7.6 7 9.8 4.1-2.2 7-5.6 7-9.8V6l-7-3Z"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linejoin="round"
                  />
                  <path
                    d="m9 12 2.2 2.2L15.5 10"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
                <span>${Math.round(message.verification.citationAccuracy * 100)}% cited</span>
                <span
                  >${Math.round(message.verification.numericFidelity * 100)}% numeric match</span
                >
                ${
                  message.verification.segmentsDropped > 0
                    ? html`<span class="is-warn">
                        ${message.verification.segmentsDropped} dropped
                      </span>`
                    : nothing
                }
              </div>
            `
          : nothing
      }
      ${
        message.citations.length > 0
          ? html`
              <div class="citations">
                <div class="citations-label">Sources</div>
                ${message.citations.map((citation) => this.renderCitation(citation))}
              </div>
            `
          : nothing
      }
      ${
        message.handoff
          ? html`
              <a
                class="handoff"
                href=${message.handoff.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                ${message.handoff.label} →
              </a>
            `
          : nothing
      }
      ${
        message.followups.length > 0 && !message.pending
          ? html`
              <div class="followups">
                ${message.followups.map(
                  (question) => html`
                    <button class="chip" @click=${() => void this.send(question)}>
                      ${question}
                    </button>
                  `,
                )}
              </div>
            `
          : nothing
      }
      ${
        eligibleForFeedback && message.messageId
          ? html`
              <div class="feedback">
                ${
                  message.feedback === "sent"
                    ? html`<span>Thanks for the feedback.</span>`
                    : message.feedback === "down"
                      ? html`
                          <span>What went wrong?</span>
                          ${FEEDBACK_REASONS.map(
                            (reason) => html`
                              <button @click=${() => void this.rate(message, -1, reason.value)}>
                                ${reason.label}
                              </button>
                            `,
                          )}
                        `
                      : html`
                          <span>Was this helpful?</span>
                          <button aria-label="Helpful" @click=${() => void this.rate(message, 1)}>
                            👍
                          </button>
                          <button
                            aria-label="Not helpful"
                            @click=${() => void this.rate(message, -1)}
                          >
                            👎
                          </button>
                        `
                }
              </div>
            `
          : nothing
      }
    `;
  }

  render(): TemplateResult {
    if (!this.open) {
      return html`
        <button class="launcher" @click=${() => (this.open = true)}>
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H9l-5 4V5.5Z"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linejoin="round"
            />
            <path
              d="M8 9h8M8 12.5h5"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
            />
          </svg>
          Ask Sahaj
        </button>
      `;
    }

    return html`
      <section
        class="panel"
        role="dialog"
        aria-label="Sahaj assistant"
        aria-modal="false"
        @keydown=${(event: KeyboardEvent) => this.onPanelKeydown(event)}
      >
        <div class="panel-head">
          <div class="mark" aria-hidden="true">स</div>
          <div class="titles">
            <strong>${this.config.brand.name || "Sahaj"}</strong>
            <span>Ask AU anything — with receipts</span>
          </div>
          <select
            aria-label="Answer language"
            .value=${this.lang}
            @change=${(event: Event) => {
              this.lang = (event.target as HTMLSelectElement).value as Lang;
            }}
          >
            ${this.config.languages.map(
              (lang) => html`<option value=${lang}>${LANGUAGE_LABELS[lang]}</option>`,
            )}
          </select>
          <button
            class="icon-button"
            aria-label="Close assistant"
            @click=${() => (this.open = false)}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
              <path
                d="m6 6 12 12M18 6 6 18"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
              />
            </svg>
          </button>
        </div>

        <div class="messages" aria-live="polite">
          ${
            this.messages.length === 0
              ? html`
                  <div class="welcome">
                    <h2>Namaste. What would you like to know?</h2>
                    <p>
                      I answer only from official AU Bank website content, and I show the source for
                      every claim. I can't see your account or move money.
                    </p>
                    <ul class="trustlist">
                      <li>
                        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                          <path
                            d="M12 3 5 6v5.2c0 4.2 2.9 7.6 7 9.8 4.1-2.2 7-5.6 7-9.8V6l-7-3Z"
                            stroke="currentColor"
                            stroke-width="1.7"
                            stroke-linejoin="round"
                          />
                        </svg>
                        Answers only from official AU pages
                      </li>
                      <li>
                        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                          <path
                            d="m5 12 4.2 4.2L19 6.5"
                            stroke="currentColor"
                            stroke-width="2"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                          />
                        </svg>
                        Every figure checked against the cited source
                      </li>
                      <li>
                        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                          <path
                            d="M4 12h16M12 4v16"
                            stroke="currentColor"
                            stroke-width="1.7"
                            stroke-linecap="round"
                            opacity="0"
                          />
                          <circle
                            cx="12"
                            cy="12"
                            r="8.2"
                            stroke="currentColor"
                            stroke-width="1.7"
                          />
                          <path
                            d="M8 12h8"
                            stroke="currentColor"
                            stroke-width="1.7"
                            stroke-linecap="round"
                          />
                        </svg>
                        No account access, no payments, no advice
                      </li>
                    </ul>
                    <div class="suggestions">
                      ${this.suggestions().map(
                        (question) => html`
                          <button class="chip" @click=${() => void this.send(question)}>
                            ${question}
                          </button>
                        `,
                      )}
                    </div>
                  </div>
                `
              : this.messages.map((message) =>
                  message.role === "user"
                    ? html`
                        <div class="row user">
                          <div class="bubble">${message.text}</div>
                        </div>
                      `
                    : html`
                        <div class="row assistant">
                          <div class="assistantwrap">
                            <div class="assistantmeta">
                              ${
                                message.verdict
                                  ? html`<span class="verdict verdict--${message.verdict}">
                                      ${verdictLabel(message.verdict)}
                                    </span>`
                                  : nothing
                              }
                              ${message.lang ? html`<em>${LANGUAGE_LABELS[message.lang]}</em>` : nothing}
                              ${
                                message.intent
                                  ? html`<span
                                      >· ${message.intent.replace("_", " ").toLowerCase()}</span
                                    >`
                                  : nothing
                              }
                              ${
                                this.config.voice.output &&
                                !message.pending &&
                                !message.error &&
                                message.text.trim().length > 0
                                  ? html`
                                      <button
                                        class="listen ${
                                          this.speakingId === message.id ? "is-speaking" : ""
                                        }"
                                        type="button"
                                        aria-label=${
                                          this.speakingId === message.id
                                            ? "Stop reading aloud"
                                            : "Read answer aloud"
                                        }
                                        aria-pressed=${
                                          this.speakingId === message.id ? "true" : "false"
                                        }
                                        @click=${() => this.speak(message)}
                                      >
                                        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                                          <path
                                            d="M4 9v6h4l5 4V5L8 9H4Z"
                                            stroke="currentColor"
                                            stroke-width="1.8"
                                            stroke-linejoin="round"
                                          />
                                          <path
                                            d="M16 9.5a4 4 0 0 1 0 5M18.5 7a7.5 7.5 0 0 1 0 10"
                                            stroke="currentColor"
                                            stroke-width="1.8"
                                            stroke-linecap="round"
                                          />
                                        </svg>
                                        ${this.speakingId === message.id ? "Stop" : "Listen"}
                                      </button>
                                    `
                                  : nothing
                              }
                            </div>
                            ${
                              message.pending && !message.text
                                ? html`
                                    <div class="skeleton" aria-label="Composing answer">
                                      <span></span><span></span><span></span>
                                    </div>
                                  `
                                : html`
                                    <div class="bubble ${message.error ? "error" : ""}">
                                      ${message.text || (message.pending ? "" : "…")}
                                      ${
                                        message.disclaimer === "general_info"
                                          ? html`<div class="citation-meta">
                                              General information only.
                                            </div>`
                                          : nothing
                                      }
                                    </div>
                                  `
                            }
                          </div>
                        </div>
                        ${this.renderAssistant(message)}
                      `,
                )
          }
          ${
            this.sending
              ? html`
                  <div class="status">
                    <span class="dot"></span>
                    <span class="dot"></span>
                    <span class="dot"></span>
                    <span
                      >${this.status === "verifying" ? "Checking sources…" : "Searching AU pages…"}</span
                    >
                  </div>
                `
              : nothing
          }
        </div>

        <footer>
          ${
            (this.config.voice.input || this.config.voice.output) && this.voiceError
              ? html`<p class="voiceerror" role="alert">${this.voiceError}</p>`
              : nothing
          }
          <form @submit=${(event: Event) => this.onSubmit(event)}>
            <textarea
              rows="1"
              maxlength="1000"
              placeholder="Ask about accounts, fees, documents…"
              aria-label="Your question"
              .value=${this.input}
              @input=${(event: Event) => {
                this.input = (event.target as HTMLTextAreaElement).value;
                this.inputMode = "text";
              }}
              @keydown=${(event: KeyboardEvent) => this.onKeydown(event)}
            ></textarea>
            ${
              this.config.voice.input
                ? html`
                    <button
                      class="mic ${this.listening ? "is-listening" : ""}"
                      type="button"
                      aria-label=${this.listening ? "Stop voice input" : "Ask by voice"}
                      aria-pressed=${this.listening ? "true" : "false"}
                      title=${this.listening ? "Stop listening" : "Ask by voice"}
                      @click=${() => (this.listening ? this.stopVoice() : this.startVoice())}
                    >
                      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <rect
                          x="9"
                          y="3"
                          width="6"
                          height="11"
                          rx="3"
                          stroke="currentColor"
                          stroke-width="1.8"
                        />
                        <path
                          d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6"
                          stroke="currentColor"
                          stroke-width="1.8"
                          stroke-linecap="round"
                        />
                      </svg>
                    </button>
                  `
                : nothing
            }
            <button
              class="send"
              type="submit"
              aria-label="Send question"
              ?disabled=${this.sending || this.input.trim().length === 0}
            >
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M4 12 20 4l-8 16-1.6-6.4L4 12Z"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linejoin="round"
                />
              </svg>
            </button>
          </form>
          <div class="hint">
            <span>Enter to send · Shift+Enter for a new line</span>
            <span>${this.config.disclaimers.general_info ? "General info, not advice" : ""}</span>
          </div>
        </footer>
      </section>
    `;
  }
}

function verdictLabel(verdict: Verdict): string {
  if (verdict === "cannot_find") return "not found";
  if (verdict === "handoff") return "handoff";
  if (verdict === "search_only") return "search only";
  return verdict;
}

function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `m-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

interface SpeechRecognitionResultLike {
  0?: { transcript: string };
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike> & { length: number };
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

interface SpeechRecognitionCtor {
  new (): SpeechRecognitionLike;
}

if (typeof customElements !== "undefined" && !customElements.get("sahaj-widget")) {
  customElements.define("sahaj-widget", SahajWidget);
}

declare global {
  interface HTMLElementTagNameMap {
    "sahaj-widget": SahajWidget;
  }
}
