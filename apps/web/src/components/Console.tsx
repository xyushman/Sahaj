import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  ArrowUp,
  BadgeCheck,
  BookOpen,
  ChevronRight,
  CircleAlert,
  FileText,
  Globe2,
  Library,
  Mic,
  MicOff,
  RotateCcw,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type {
  Citation,
  DoneEvent,
  FactChip,
  FeedbackReason,
  Handoff,
  Intent,
  Lang,
  MetaEvent,
  Verdict,
} from "@sahaj/types";
import {
  DEMO_SCRIPTS,
  FALLBACK_SOURCES,
  LANG_LABEL,
  SUGGESTIONS,
  type SourcePage,
} from "../data/showcase";
import {
  createSession,
  getSources,
  preferredRequestLang,
  sendFeedback,
  streamChat,
  type SessionInfo,
} from "../lib/api";
import type { WorkspaceQuery } from "../lib/workspace";
import { LogoMark } from "./Logo";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  pending: boolean;
  messageId?: string;
  lang?: Lang;
  intent?: Intent;
  citations: Citation[];
  facts: FactChip[];
  followups: string[];
  handoff: Handoff | null;
  verdict?: Verdict;
  confidence?: number;
  disclaimer?: "general_info" | "none";
  verification?: DoneEvent["verification"];
  stageMs?: DoneEvent["stageMs"];
  usage?: DoneEvent["usage"];
  fallback?: DoneEvent["fallback"];
  stage?: "retrieving" | "generating" | "verifying" | "streaming" | "done";
  feedback?: "up" | "down" | "sent";
  error?: string;
}

export interface ConsoleSeed {
  question: string;
  lang: string;
  nonce: number;
}

type Mode = "connecting" | "live" | "demo";

let idCounter = 0;
const nextId = (): string => `m${Date.now()}-${(idCounter += 1)}`;

export function Console({
  seed = null,
  variant = "site",
  onRecord,
}: {
  seed?: ConsoleSeed | null;
  variant?: "site" | "app";
  onRecord?: (record: WorkspaceQuery) => void;
}): ReactNode {
  const [mode, setMode] = useState<Mode>("connecting");
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [sources, setSources] = useState<SourcePage[]>(FALLBACK_SOURCES);
  const [corpusVersion, setCorpusVersion] = useState("2026.12.10-demo.1");
  const [lang, setLang] = useState<Lang>("en");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [activeCitation, setActiveCitation] = useState<Citation | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const voiceModeRef = useRef<"text" | "voice">("text");
  const sentSeed = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const [info, corpus] = await Promise.all([
          createSession("auto"),
          getSources().catch(() => null),
        ]);
        if (cancelled) return;
        setSession(info);
        setMode("live");
        if (corpus) {
          setSources(corpus.pages);
          setCorpusVersion(corpus.version);
        }
      } catch {
        if (cancelled) return;
        setMode("demo");
        setNotice(
          "The API is not reachable from this page, so the console is playing a recorded answer. Start apps/api to go live.",
        );
      }
    })();

    return () => {
      cancelled = true;
      abortRef.current?.abort();
      recognitionRef.current?.stop();
      recognitionRef.current = null;
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    const node = threadRef.current;
    if (!node) return;
    node.scrollTo({ top: node.scrollHeight, behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    if (!activeCitation) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActiveCitation(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeCitation]);

  const patch = useCallback((id: string, updater: (message: ChatMessage) => ChatMessage) => {
    setMessages((current) =>
      current.map((message) => (message.id === id ? updater(message) : message)),
    );
  }, []);

  const stopVoice = useCallback(() => {
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    setListening(false);
    recognition?.stop();
  }, []);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingId(null);
  }, []);

  const send = useCallback(
    async (raw: string, requestedLang: Lang = lang, inputMode: "text" | "voice" = "text") => {
      const text = raw.trim();
      if (text.length === 0 || busy) return;

      setNotice(null);
      setVoiceError(null);
      stopVoice();
      stopSpeaking();
      voiceModeRef.current = "text";
      setInput("");
      setBusy(true);
      const userMessage: ChatMessage = {
        id: nextId(),
        role: "user",
        text,
        pending: false,
        citations: [],
        facts: [],
        followups: [],
        handoff: null,
        lang: requestedLang,
      };
      const assistantId = nextId();
      const assistantMessage: ChatMessage = {
        id: assistantId,
        role: "assistant",
        text: "",
        pending: true,
        citations: [],
        facts: [],
        followups: [],
        handoff: null,
        stage: "retrieving",
      };
      setMessages((current) => [...current, userMessage, assistantMessage]);

      const controller = new AbortController();
      abortRef.current = controller;
      let completed = false;
      let messageId: string | null = null;
      let resolvedLang = requestedLang;
      const turn: { citations: Citation[]; facts: FactChip[] } = { citations: [], facts: [] };

      const record = (done: DoneEvent) => {
        if (!onRecord) return;
        onRecord({
          id: messageId ?? assistantId,
          question: text,
          lang: resolvedLang,
          verdict: done.verdict,
          citations: turn.citations.map((citation) => ({
            title: citation.title,
            url: citation.url,
            pageType: citation.pageType,
          })),
          facts: turn.facts.map((fact) => ({ label: fact.label, value: fact.value })),
          latencyMs: done.stageMs
            ? done.stageMs.retrieve + done.stageMs.generate + done.stageMs.verify
            : 0,
          costUsd: done.usage?.costUsd ?? null,
          at: new Date().toISOString(),
          source: variant,
          mode: "live",
        });
      };

      try {
        if (mode === "live" && session) {
          await streamChat(
            session,
            {
              sessionId: session.sessionId,
              message: text,
              inputMode,
              lang: preferredRequestLang(requestedLang),
            },
            {
              onMeta: (meta: MetaEvent) => {
                messageId = meta.messageId;
                resolvedLang = meta.lang;
                patch(assistantId, (message) => ({
                  ...message,
                  messageId: meta.messageId,
                  lang: meta.lang,
                  intent: meta.intent,
                  stage: "retrieving",
                }));
              },
              onStatus: ({ stage }) => {
                patch(assistantId, (message) => ({ ...message, stage }));
              },
              onToken: ({ text: token }) => {
                patch(assistantId, (message) => ({
                  ...message,
                  text: message.text + token,
                  stage: "streaming",
                }));
              },
              onFacts: (facts) => {
                turn.facts = facts;
                patch(assistantId, (message) => ({ ...message, facts }));
              },
              onRetract: ({ segments, citations, facts, handoff, done }) => {
                // The verifier disagreed with the streamed text. Show only what
                // survived and say nothing about the discarded draft.
                turn.citations = citations;
                turn.facts = facts;
                patch(assistantId, (message) => ({
                  ...message,
                  text: segments.map((segment) => segment.text).join("\n\n"),
                  citations,
                  facts,
                  handoff,
                  verdict: done.verdict,
                  stage: "done",
                }));
              },
              onCitations: (citations) => {
                turn.citations = citations;
                patch(assistantId, (message) => ({ ...message, citations }));
              },
              onFollowups: (followups) => {
                patch(assistantId, (message) => ({ ...message, followups }));
              },
              onHandoff: (handoff) => {
                patch(assistantId, (message) => ({ ...message, handoff }));
              },
              onDone: (done) => {
                completed = true;
                record(done);
                patch(assistantId, (message) => ({
                  ...message,
                  pending: false,
                  stage: "done",
                  verdict: done.verdict,
                  confidence: done.confidence,
                  disclaimer: done.disclaimer,
                  verification: done.verification,
                  stageMs: done.stageMs,
                  usage: done.usage,
                  fallback: done.fallback,
                }));
              },
              onError: (error) => {
                completed = true;
                patch(assistantId, (message) => ({
                  ...message,
                  pending: false,
                  stage: "done",
                  error: error.error,
                }));
              },
            },
            controller.signal,
          );
        } else {
          await playRecorded(assistantId, text, requestedLang, patch);
          completed = true;
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        if (mode === "live") {
          await playRecorded(assistantId, text, requestedLang, patch).catch(() => undefined);
          setNotice(
            "The stream dropped, so this is the recorded fallback. The API may be restarting.",
          );
          completed = true;
        } else if (!completed) {
          patch(assistantId, (message) => ({
            ...message,
            pending: false,
            error: error instanceof Error ? error.message : "Could not answer right now.",
          }));
        }
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
        setBusy(false);
        patch(assistantId, (message) => ({ ...message, pending: false }));
      }
    },
    // `busy` is intentionally included: it prevents double-send while streaming.
    [busy, lang, mode, onRecord, patch, session, stopSpeaking, stopVoice, variant],
  );

  useEffect(() => {
    if (!seed) return;
    setLang(seed.lang as Lang);
    setInput(seed.question);
    if ((mode === "live" || mode === "demo") && sentSeed.current !== seed.nonce) {
      sentSeed.current = seed.nonce;
      void send(seed.question, seed.lang as Lang);
    }
    // React to a new seed, and to the session becoming ready after the seed arrived.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, seed?.nonce]);

  const reset = useCallback(async () => {
    abortRef.current?.abort();
    stopVoice();
    stopSpeaking();
    voiceModeRef.current = "text";
    setMessages([]);
    setInput("");
    setNotice(null);
    setVoiceError(null);
    setBusy(false);
    if (mode === "live") {
      try {
        const info = await createSession(lang === "hi" ? "hi" : "auto");
        setSession(info);
      } catch {
        setMode("demo");
      }
    }
  }, [lang, mode, stopSpeaking, stopVoice]);

  const lastAssistant = useMemo(
    () =>
      [...messages]
        .reverse()
        .find((message) => message.role === "assistant" && message.stage === "done"),
    [messages],
  );

  const submitInput = () => {
    const mode = voiceModeRef.current;
    void send(input, lang, mode);
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submitInput();
  };

  const startVoice = () => {
    if (listening) {
      stopVoice();
      return;
    }

    const SpeechRecognitionCtor =
      (window as unknown as { SpeechRecognition?: SpeechRecognitionLikeConstructor })
        .SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: SpeechRecognitionLikeConstructor })
        .webkitSpeechRecognition;

    if (!SpeechRecognitionCtor) {
      setVoiceError(
        "This browser does not expose the Web Speech API. Chrome and Edge do; you can still type.",
      );
      return;
    }

    stopSpeaking();
    const recognition = new SpeechRecognitionCtor();
    recognition.lang = lang === "hi" ? "hi-IN" : "en-IN";
    recognition.interimResults = true;
    recognition.continuous = false;

    recognition.onresult = (event) => {
      if (recognitionRef.current !== recognition) return;
      const transcript = Array.from(event.results)
        .map((result) => result[0]?.transcript ?? "")
        .join(" ")
        .trim();
      setInput(transcript);
      if (transcript) voiceModeRef.current = "voice";
      textareaRef.current?.focus();
    };
    recognition.onerror = (event) => {
      if (recognitionRef.current !== recognition) return;
      setListening(false);
      const code = event.error;
      setVoiceError(
        code === "not-allowed" || code === "service-not-allowed"
          ? "Microphone permission was denied. Allow it or type instead."
          : code === "no-speech"
            ? "No speech heard. Try again or type instead."
            : `Voice input stopped (${code}). You can type instead.`,
      );
    };
    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return;
      recognitionRef.current = null;
      setListening(false);
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setListening(true);
      setVoiceError(null);
    } catch {
      recognitionRef.current = null;
      setListening(false);
      setVoiceError("Voice input could not start. Type instead.");
    }
  };

  const speak = (message: ChatMessage) => {
    if (
      typeof window === "undefined" ||
      !("speechSynthesis" in window) ||
      typeof SpeechSynthesisUtterance === "undefined"
    ) {
      setVoiceError("This browser does not support speech output. Chrome, Edge and Safari do.");
      return;
    }
    if (speakingId === message.id) {
      stopSpeaking();
      return;
    }
    const text = message.text.trim();
    if (!text) return;
    stopVoice();
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const locale = message.lang === "hi" ? "hi-IN" : "en-IN";
    utterance.lang = locale;
    const voice = window.speechSynthesis
      .getVoices()
      .find((candidate) => candidate.lang.toLowerCase().startsWith(locale.slice(0, 2)));
    if (voice) utterance.voice = voice;
    utterance.onend = () => {
      setSpeakingId((current) => (current === message.id ? null : current));
    };
    utterance.onerror = () => {
      setSpeakingId((current) => (current === message.id ? null : current));
      setVoiceError("Speech output stopped. You can keep reading instead.");
    };
    setVoiceError(null);
    setSpeakingId(message.id);
    window.speechSynthesis.speak(utterance);
  };

  const feedback = async (message: ChatMessage, rating: 1 | -1) => {
    if (!message.messageId || message.feedback) return;
    const reason: FeedbackReason | undefined = rating === -1 ? "wrong" : undefined;
    patch(message.id, (current) => ({ ...current, feedback: rating === 1 ? "up" : "down" }));
    await sendFeedback(session, message.messageId, rating, reason);
    patch(message.id, (current) => ({ ...current, feedback: "sent" }));
  };

  const suggestions = SUGGESTIONS[lang] ?? SUGGESTIONS.en ?? [];

  return (
    <section
      className={`console-section ${variant === "app" ? "console-section--app" : ""}`}
      id="console"
    >
      <div className={variant === "app" ? "console-plain" : "shell"}>
        {variant === "site" ? (
          <div className="console-heading">
            <div>
              <h2>Ask Sahaj</h2>
              <p>
                Real retrieval, a real verifier and a live SSE stream. Ask in English, Hindi or
                Hinglish, or use the microphone.
              </p>
            </div>
            <div className={`mode-badge mode-badge--${mode}`}>
              <i />
              {mode === "live" ? "Live API" : mode === "demo" ? "Recorded demo" : "Connecting"}
            </div>
          </div>
        ) : null}

        <div className="console-frame">
          <div className="console-topbar">
            <div className="console-topbar__brand">
              <LogoMark size={22} />
              <div>
                <strong>Sahaj</strong>
                <small>
                  <ShieldCheck size={11} /> Public AU pages only
                </small>
              </div>
            </div>

            <div className="lang-switch" role="group" aria-label="Answer language">
              {(["en", "hi", "hinglish"] as Lang[]).map((candidate) => (
                <button
                  key={candidate}
                  type="button"
                  className={lang === candidate ? "is-active" : undefined}
                  onClick={() => setLang(candidate)}
                >
                  {LANG_LABEL[candidate]}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="icon-button"
              onClick={() => void reset()}
              title="New chat"
            >
              <RotateCcw size={15} />
              <span>New chat</span>
            </button>
          </div>

          <div className="console-body">
            <aside className="console-rail">
              <div className="rail-card">
                <div className="rail-card__head">
                  <Library size={14} />
                  <span>Retrieval corpus</span>
                  <em className="mono">{sources.length}</em>
                </div>
                <p className="rail-note">
                  Curated public snapshot <span className="mono">{corpusVersion}</span>. Every
                  citation resolves to one of these pages.
                </p>
                <ul className="rail-sources">
                  {sources.slice(0, 4).map((source) => (
                    <li key={source.id}>
                      <button
                        type="button"
                        onClick={() =>
                          setActiveCitation({
                            id: source.id,
                            title: source.title,
                            url: source.url,
                            snippet: source.summary,
                            lastVerified: source.lastVerified,
                            pageType: source.pageType,
                          })
                        }
                      >
                        <span className={`filetype filetype--${source.pageType}`}>
                          {source.pageType === "pdf" ? "PDF" : "WEB"}
                        </span>
                        <span>
                          <strong>{source.title.split("—")[0]}</strong>
                          <small>{source.chunks} chunks</small>
                        </span>
                        <ChevronRight size={13} />
                      </button>
                    </li>
                  ))}
                </ul>
                <a className="rail-link" href="#coverage">
                  Browse indexed pages <ChevronRight size={13} />
                </a>
              </div>

              <div className="rail-card rail-card--dark">
                <div className="rail-card__head">
                  <ShieldCheck size={14} />
                  <span>Last verified turn</span>
                </div>
                {lastAssistant?.verification ? (
                  <div className="trace-list">
                    <TraceRow
                      label="Citation accuracy"
                      value={`${Math.round(lastAssistant.verification.citationAccuracy * 100)}%`}
                    />
                    <TraceRow
                      label="Numeric fidelity"
                      value={`${Math.round(lastAssistant.verification.numericFidelity * 100)}%`}
                    />
                    <TraceRow
                      label="Segments dropped"
                      value={String(lastAssistant.verification.segmentsDropped)}
                    />
                    <TraceRow label="Verdict" value={lastAssistant.verdict ?? "—"} />
                  </div>
                ) : (
                  <p className="rail-note">
                    Ask a question. The verifier reports citation accuracy, numeric fidelity and any
                    dropped segment here.
                  </p>
                )}
              </div>

              <div className="rail-foot">
                <span>Snapshot · 19 pages</span>
                <span className="mono">v0.2</span>
              </div>
            </aside>

            <div className="chat-panel">
              <div className="chat-thread" ref={threadRef} aria-live="polite">
                {messages.length === 0 ? (
                  <div className="empty-state">
                    <div className="empty-state__mark">
                      <Globe2 size={22} />
                    </div>
                    <h2>Ask about an account, a fee or a document.</h2>
                    <p>
                      Try a product question, a charge, a document checklist or a process. If the
                      answer is not in the indexed pages, Sahaj says so.
                    </p>
                    <div className="suggestions">
                      {suggestions.map((suggestion) => (
                        <button
                          key={suggestion}
                          type="button"
                          onClick={() => void send(suggestion)}
                          disabled={busy}
                        >
                          <span>{suggestion}</span>
                          <ArrowUp size={13} />
                        </button>
                      ))}
                    </div>
                    <div className="empty-state__foot">
                      <span>
                        <ShieldCheck size={12} /> Never share OTP, PIN, CVV, card or account
                        numbers.
                      </span>
                      <span className="mono">
                        {mode === "live" ? "SSE · v1/chat" : "recorded demo"}
                      </span>
                    </div>
                  </div>
                ) : null}

                {messages.map((message) =>
                  message.role === "user" ? (
                    <div className="chat-user" key={message.id}>
                      <div>
                        <span className="chat-user__meta">
                          You
                          {message.lang ? <em>{LANG_LABEL[message.lang]}</em> : null}
                        </span>
                        <p>{message.text}</p>
                      </div>
                      <span className="avatar avatar--user">Y</span>
                    </div>
                  ) : (
                    <AssistantMessage
                      key={message.id}
                      message={message}
                      onCitation={setActiveCitation}
                      onFollowUp={(question) => void send(question)}
                      onFeedback={(rating) => void feedback(message, rating)}
                      onSpeak={() => speak(message)}
                      speaking={speakingId === message.id}
                      busy={busy}
                    />
                  ),
                )}
              </div>

              <div className="composer-wrap">
                {notice ? (
                  <div className="notice">
                    <CircleAlert size={14} />
                    <span>{notice}</span>
                    <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss">
                      <X size={13} />
                    </button>
                  </div>
                ) : null}
                {voiceError ? (
                  <div className="notice notice--warn">
                    <MicOff size={14} />
                    <span>{voiceError}</span>
                    <button type="button" onClick={() => setVoiceError(null)} aria-label="Dismiss">
                      <X size={13} />
                    </button>
                  </div>
                ) : null}

                <form className="composer" onSubmit={onSubmit}>
                  <textarea
                    ref={textareaRef}
                    value={input}
                    onChange={(event) => {
                      voiceModeRef.current = "text";
                      setInput(event.target.value);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.shiftKey) {
                        event.preventDefault();
                        submitInput();
                      }
                    }}
                    placeholder={listening ? "Listening… speak now" : "Ask a question…"}
                    rows={1}
                    maxLength={1000}
                    aria-label="Your question"
                  />
                  <div className="composer__actions">
                    <button
                      type="button"
                      className={`mic-button ${listening ? "is-listening" : ""}`}
                      onClick={startVoice}
                      title={listening ? "Stop voice input" : "Voice input (Web Speech API)"}
                      aria-label={listening ? "Stop voice input" : "Start voice input"}
                      aria-pressed={listening}
                    >
                      {listening ? <span className="pulse" /> : <Mic size={16} />}
                      <span>{listening ? "Listening" : "Voice"}</span>
                    </button>
                    <button
                      type="submit"
                      className="send-button"
                      disabled={busy || input.trim().length === 0}
                      aria-label="Send question"
                    >
                      <ArrowUp size={17} />
                    </button>
                  </div>
                </form>
                <div className="composer__foot">
                  <span>
                    <ShieldCheck size={11} /> General information only. Not financial advice.
                  </span>
                  <span className="mono">{input.length}/1000</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {activeCitation ? (
        <CitationDrawer citation={activeCitation} onClose={() => setActiveCitation(null)} />
      ) : null}
    </section>
  );
}

function AssistantMessage({
  message,
  onCitation,
  onFollowUp,
  onFeedback,
  onSpeak,
  speaking,
  busy,
}: {
  message: ChatMessage;
  onCitation: (citation: Citation) => void;
  onFollowUp: (question: string) => void;
  onFeedback: (rating: 1 | -1) => void;
  onSpeak: () => void;
  speaking: boolean;
  busy: boolean;
}): ReactNode {
  const tone =
    message.verdict === "cannot_find" || message.verdict === "search_only"
      ? "warn"
      : message.verdict === "handoff" || message.verdict === "refused"
        ? "neutral"
        : "good";

  return (
    <div className={`chat-assistant chat-assistant--${tone}`}>
      <span className="avatar avatar--bot" aria-hidden="true">
        S
      </span>
      <div className="chat-assistant__body">
        <div className="chat-assistant__meta">
          <strong>Sahaj</strong>
          {message.intent ? <span className="intent-tag">{message.intent}</span> : null}
          {message.lang ? <em>{LANG_LABEL[message.lang]}</em> : null}
          {message.verdict ? (
            <span className={`verdict verdict--${message.verdict}`}>
              {message.verdict === "answered" ? "answered" : message.verdict.replace("_", " ")}
            </span>
          ) : null}
          {!message.pending && !message.error && message.text.trim().length > 0 ? (
            <button
              type="button"
              className={`read-button ${speaking ? "is-speaking" : ""}`}
              onClick={onSpeak}
              aria-label={speaking ? "Stop reading answer aloud" : "Read answer aloud"}
              aria-pressed={speaking}
              title={speaking ? "Stop reading aloud" : "Read answer aloud"}
            >
              {speaking ? <VolumeX size={12} /> : <Volume2 size={12} />}
              <span>{speaking ? "Stop" : "Listen"}</span>
            </button>
          ) : null}
        </div>

        {message.stage && message.stage !== "done" && message.text.length === 0 ? (
          <div className="thinking">
            <span className="thinking__dot" />
            <span className="thinking__dot" />
            <span className="thinking__dot" />
            <em>
              {message.stage === "retrieving"
                ? "Retrieving official pages…"
                : message.stage === "generating"
                  ? "Writing from cited pages…"
                  : message.stage === "verifying"
                    ? "Checking citations and numbers…"
                    : "Writing…"}
            </em>
          </div>
        ) : null}

        {message.text.length > 0 ? (
          <p className="answer-text">
            {message.text}
            {message.pending ? <span className="caret" /> : null}
          </p>
        ) : null}

        {message.facts.length > 0 ? (
          <div className="fact-row fact-row--console">
            {message.facts.map((fact) => (
              <button
                type="button"
                className="fact-chip"
                key={fact.id}
                onClick={() => {
                  const citation = message.citations.find((item) => item.id === fact.sourceId);
                  if (citation) onCitation(citation);
                }}
              >
                <small>{fact.label.split("·")[0]?.trim()}</small>
                <strong>{fact.value}</strong>
                <span>{fact.label.split("·")[1]?.trim()}</span>
              </button>
            ))}
          </div>
        ) : null}

        {message.citations.length > 0 ? (
          <div className="citation-row citation-row--console">
            {message.citations.map((citation, index) => (
              <button
                key={citation.id}
                type="button"
                className="citation"
                onClick={() => onCitation(citation)}
              >
                <span className="citation__n">{index + 1}</span>
                <span>
                  <strong>{citation.title.split("—")[0]}</strong>
                  <small>{citation.title.split("—")[1]?.trim() ?? hostOf(citation.url)}</small>
                </span>
                {citation.pageType === "pdf" ? <FileText size={13} /> : <BookOpen size={13} />}
              </button>
            ))}
          </div>
        ) : null}

        {message.handoff ? (
          <a className="handoff-card" href={message.handoff.url} target="_blank" rel="noreferrer">
            <span>
              <ShieldCheck size={15} />
              <strong>{message.handoff.label}</strong>
              <small>{message.handoff.reason}</small>
            </span>
            <ChevronRight size={15} />
          </a>
        ) : null}

        {message.disclaimer === "general_info" ? (
          <p className="disclaimer">
            General information from the AU Bank website — not personalised financial advice.
          </p>
        ) : null}

        {message.verification || message.stageMs ? (
          <div className="answer-metrics">
            {message.verification && message.verdict === "answered" ? (
              <>
                <span title="Citations that exist in the retrieval set">
                  <BadgeCheck size={11} />
                  {Math.round(message.verification.citationAccuracy * 100)}% cited
                </span>
                <span title="Numbers that match a cited source or the Fact Registry">
                  {Math.round(message.verification.numericFidelity * 100)}% numeric match
                </span>
                {message.verification.segmentsDropped > 0 ? (
                  <span className="is-warn">{message.verification.segmentsDropped} dropped</span>
                ) : null}
              </>
            ) : message.verdict && message.verdict !== "answered" ? (
              <span
                className={
                  message.verdict === "cannot_find"
                    ? "metric-note metric-note--warn"
                    : "metric-note"
                }
              >
                {verdictNote(message.verdict)}
              </span>
            ) : null}
            {message.stageMs ? (
              <>
                {message.stageMs.firstToken !== undefined &&
                message.stageMs.firstToken <
                  message.stageMs.retrieve + message.stageMs.generate + message.stageMs.verify ? (
                  <span className="mono" title="Time until the first verified segment appeared">
                    first token {message.stageMs.firstToken}ms
                  </span>
                ) : null}
                <span className="mono">
                  {message.stageMs.retrieve + message.stageMs.generate + message.stageMs.verify}ms
                </span>
                {message.usage ? (
                  <span
                    className="mono"
                    title={
                      message.usage.tokensFrom === "cache"
                        ? "Served from the answer cache. No model call, no bill."
                        : `List price · ${message.usage.tokensFrom} tokens · ${message.usage.priceSource} price`
                    }
                  >
                    {message.usage.tokensFrom === "cache"
                      ? "cache"
                      : message.usage.costUsd === null
                        ? "unpriced"
                        : formatCost(message.usage.costUsd)}
                  </span>
                ) : null}
              </>
            ) : null}
          </div>
        ) : null}

        {message.followups.length > 0 ? (
          <div className="followups">
            <span>Next</span>
            {message.followups.map((followup) => (
              <button
                key={followup}
                type="button"
                onClick={() => onFollowUp(followup)}
                disabled={busy}
              >
                {followup}
                <ArrowUp size={11} />
              </button>
            ))}
          </div>
        ) : null}

        {message.error ? (
          <div className="message-error">
            <CircleAlert size={13} /> {message.error}
          </div>
        ) : null}

        {message.messageId ? (
          <div className="message-actions">
            <span>Was this helpful?</span>
            <button
              type="button"
              onClick={() => onFeedback(1)}
              disabled={Boolean(message.feedback)}
              className={
                message.feedback === "up" || message.feedback === "sent" ? "is-on" : undefined
              }
              aria-label="Helpful"
            >
              <ThumbsUp size={13} />
            </button>
            <button
              type="button"
              onClick={() => onFeedback(-1)}
              disabled={Boolean(message.feedback)}
              className={message.feedback === "down" ? "is-on" : undefined}
              aria-label="Not helpful"
            >
              <ThumbsDown size={13} />
            </button>
            {message.feedback === "sent" ? <em>Thanks — logged for review.</em> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function TraceRow({ label, value }: { label: string; value: string }): ReactNode {
  return (
    <div className="trace-row">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function CitationDrawer({
  citation,
  onClose,
}: {
  citation: Citation;
  onClose: () => void;
}): ReactNode {
  return (
    <div className="drawer-backdrop" onClick={onClose} role="presentation">
      <aside
        className="citation-drawer"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Citation detail"
      >
        <div className="citation-drawer__top">
          <span className="filetype filetype--html">SOURCE</span>
          <button type="button" onClick={onClose} aria-label="Close citation">
            <X size={16} />
          </button>
        </div>
        <h3>{citation.title}</h3>
        <p className="citation-drawer__url mono">{citation.url}</p>
        <blockquote>{citation.snippet}</blockquote>
        <dl>
          <div>
            <dt>Page type</dt>
            <dd>{citation.pageType.toUpperCase()}</dd>
          </div>
          <div>
            <dt>Last verified</dt>
            <dd>
              {new Date(citation.lastVerified).toLocaleDateString("en-IN", {
                day: "numeric",
                month: "short",
                year: "numeric",
              })}
            </dd>
          </div>
          <div>
            <dt>Chunk id</dt>
            <dd className="mono">{citation.id}</dd>
          </div>
        </dl>
        <a
          className="button button--primary button--small"
          href={citation.url}
          target="_blank"
          rel="noreferrer"
        >
          Open the official page
          <ArrowUp size={13} />
        </a>
        <p className="drawer-foot">
          <ShieldCheck size={12} /> Only for verifying this answer. Always confirm current figures
          on the official page.
        </p>
      </aside>
    </div>
  );
}

/* ── Recorded fallback ──────────────────────────────────────────────────── */

async function playRecorded(
  assistantId: string,
  question: string,
  lang: Lang,
  patch: (id: string, updater: (message: ChatMessage) => ChatMessage) => void,
): Promise<void> {
  const script = pickScript(question, lang);
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  patch(assistantId, (message) => ({
    ...message,
    lang: script.lang,
    intent: script.id === "block-card" ? "SECURE_ACTION" : "INFO",
    stage: "retrieving",
    messageId: "demo-recorded",
  }));
  await wait(reduce ? 40 : 260);
  patch(assistantId, (message) => ({ ...message, stage: "verifying" }));
  await wait(reduce ? 40 : 240);

  if (!reduce) {
    const words = script.answer.split(/(\s+)/);
    let index = 0;
    while (index < words.length) {
      const chunk = words.slice(index, index + 5).join("");
      patch(assistantId, (message) => ({
        ...message,
        text: message.text + chunk,
        stage: "streaming",
      }));
      index += 5;
      await wait(22);
    }
  } else {
    patch(assistantId, (message) => ({ ...message, text: script.answer, stage: "streaming" }));
  }

  patch(assistantId, (message) => ({
    ...message,
    facts: script.facts,
    citations: script.citations,
    verdict: script.verdict,
    confidence: 0.9,
    disclaimer: "general_info",
    verification: {
      citationAccuracy: script.trace.citationAccuracy,
      numericFidelity: script.trace.numericFidelity,
      segmentsDropped: script.trace.dropped,
    },
    stageMs: {
      retrieve: script.trace.retrieveMs,
      generate: script.trace.generateMs,
      verify: script.trace.verifyMs,
    },
    followups: ["Show the charges for this", "What documents are needed?"],
    stage: "done",
    pending: false,
  }));
}

function pickScript(question: string, lang: Lang): (typeof DEMO_SCRIPTS)[number] {
  const text = question.toLowerCase();
  const byLang = DEMO_SCRIPTS.filter((script) => script.lang === lang);
  const pool = byLang.length > 0 ? byLang : DEMO_SCRIPTS;
  const keywords: Array<[RegExp, string]> = [
    [/balance|minimum|बैलेंस|kitna/, "balance-hi"],
    [/card|block|kho|खोया|lost/, "block-card"],
    [/fd|fixed|deposit|rate|ब्याज|senior/, "fd-rates"],
    [/document|kyc|pan|aadhaar|दस्तावेज़|documents/, "documents"],
  ];
  for (const [pattern, id] of keywords) {
    if (pattern.test(text)) {
      const exact = DEMO_SCRIPTS.find((script) => script.id === id);
      if (exact) return exact;
    }
  }
  return pool[0] ?? DEMO_SCRIPTS[0]!;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace("www.", "");
  } catch {
    return url;
  }
}

function verdictNote(verdict: Verdict): string {
  switch (verdict) {
    case "cannot_find":
      return "No grounded answer · showing closest official pages";
    case "search_only":
      return "Model unavailable · ranked official pages only, nothing written";
    case "refused":
      return "Refused before retrieval · no model call";
    case "handoff":
      return "Official handoff · no account access";
    case "error":
      return "Request failed before verification";
    default:
      return verdict.replace("_", " ");
  }
}

function formatCost(value: number): string {
  if (value === 0) return "$0.00";
  if (value < 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(2)}`;
}

/* ── Web Speech API typings (not in lib.dom for every browser) ──────────── */

interface SpeechRecognitionResultLike {
  0?: { transcript: string };
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike> & {
    length: number;
  };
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

interface SpeechRecognitionLikeConstructor {
  new (): SpeechRecognitionLike;
}
