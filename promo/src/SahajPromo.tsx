import type { CSSProperties, ReactNode } from "react";
import {
  AbsoluteFill,
  Easing,
  Sequence,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { COLORS, FILM, FONT } from "./theme";

/* ── Scene map ───────────────────────────────────────────────────────────── */

const SCENES = {
  promise: { from: 0, duration: 120 },
  question: { from: 120, duration: 280 },
  proof: { from: 400, duration: 260 },
  refusal: { from: 660, duration: 180 },
  end: { from: 840, duration: 60 },
} as const;

/* ── Small motion helpers ────────────────────────────────────────────────── */

function useRise(delay = 0, distance = 28): CSSProperties {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const progress = spring({
    frame: frame - delay,
    fps,
    config: { damping: 200, stiffness: 120, mass: 0.7 },
  });

  return {
    opacity: interpolate(progress, [0, 1], [0, 1]),
    transform: `translateY(${interpolate(progress, [0, 1], [distance, 0])}px)`,
  };
}

function useExit(duration: number, length = 14): number {
  const frame = useCurrentFrame();
  return interpolate(frame, [duration - length, duration], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
}

function Grain() {
  return (
    <AbsoluteFill
      style={{
        pointerEvents: "none",
        opacity: 0.05,
        backgroundImage:
          "radial-gradient(rgba(255,255,255,0.7) 0.5px, transparent 0.6px), radial-gradient(rgba(255,255,255,0.4) 0.5px, transparent 0.6px)",
        backgroundSize: "4px 4px, 7px 7px",
        backgroundPosition: "0 0, 2px 3px",
        mixBlendMode: "overlay",
      }}
    />
  );
}

function Field() {
  return (
    <AbsoluteFill
      style={{
        background: `
          radial-gradient(1200px 700px at 78% -8%, rgba(124,92,255,0.22), transparent 62%),
          radial-gradient(900px 620px at 8% 108%, rgba(120,224,176,0.08), transparent 60%),
          ${COLORS.bg}`,
      }}
    >
      <Grain />
    </AbsoluteFill>
  );
}

/* ── Promise ─────────────────────────────────────────────────────────────── */

function PromiseScene() {
  const frame = useCurrentFrame();
  const exit = useExit(SCENES.promise.duration);
  const lineA = useRise(4, 34);
  const lineB = useRise(18, 34);
  const underline = interpolate(frame, [46, 74], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.cubic),
  });
  const footer = useRise(66, 16);

  return (
    <AbsoluteFill style={{ opacity: exit, justifyContent: "center", padding: "0 160px" }}>
      <div
        style={{
          ...lineA,
          fontFamily: FONT.serif,
          fontSize: 154,
          lineHeight: 0.95,
          color: COLORS.ink,
        }}
      >
        Ask AU anything.
      </div>
      <div style={{ ...lineB, marginTop: 12 }}>
        <span
          style={{
            fontFamily: FONT.serif,
            fontSize: 154,
            lineHeight: 0.95,
            color: COLORS.violetSoft,
            fontStyle: "italic",
          }}
        >
          Get receipts.
        </span>
        <div
          style={{
            width: `${underline * 100}%`,
            height: 6,
            marginTop: 14,
            borderRadius: 99,
            background: `linear-gradient(90deg, ${COLORS.violet}, ${COLORS.mint})`,
          }}
        />
      </div>
      <div
        style={{
          ...footer,
          marginTop: 52,
          fontFamily: FONT.mono,
          fontSize: 18,
          letterSpacing: "0.18em",
          textTransform: "uppercase",
          color: COLORS.muted,
        }}
      >
        Trust-first conversational search · AUreka 2026
      </div>
    </AbsoluteFill>
  );
}

/* ── Console chrome ──────────────────────────────────────────────────────── */

function ConsoleFrame({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div
      style={{
        width: 1480,
        height: 780,
        borderRadius: 24,
        border: `1px solid ${COLORS.line}`,
        background: "rgba(9,12,20,0.86)",
        boxShadow: "0 60px 160px rgba(0,0,0,0.55)",
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 14,
          padding: "18px 24px",
          borderBottom: `1px solid ${COLORS.line}`,
          background: "rgba(255,255,255,0.02)",
        }}
      >
        <div
          style={{
            width: 34,
            height: 34,
            borderRadius: 17,
            background: `conic-gradient(from 210deg, ${COLORS.mint}, ${COLORS.saffron}, ${COLORS.violet}, ${COLORS.mint})`,
          }}
        />
        <div style={{ fontFamily: FONT.sans, fontSize: 19, fontWeight: 700, color: COLORS.ink }}>
          Sahaj
        </div>
        <div
          style={{
            marginLeft: 8,
            padding: "4px 10px",
            borderRadius: 99,
            border: "1px solid rgba(120,224,176,0.35)",
            color: COLORS.mint,
            fontFamily: FONT.mono,
            fontSize: 11,
            letterSpacing: "0.12em",
          }}
        >
          LIVE API
        </div>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          {["English", "हिंदी", "Hinglish"].map((lang, index) => (
            <div
              key={lang}
              style={{
                padding: "6px 12px",
                borderRadius: 99,
                fontFamily: FONT.sans,
                fontSize: 13,
                color: index === 0 ? COLORS.ink : COLORS.dim,
                background: index === 0 ? "rgba(255,255,255,0.08)" : "transparent",
                border: `1px solid ${index === 0 ? COLORS.line : "transparent"}`,
              }}
            >
              {lang}
            </div>
          ))}
        </div>
        <div
          style={{
            padding: "6px 12px",
            borderRadius: 99,
            border: `1px solid ${COLORS.line}`,
            fontFamily: FONT.mono,
            fontSize: 11,
            color: COLORS.muted,
          }}
        >
          {label}
        </div>
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>{children}</div>
    </div>
  );
}

function RailStep({ label, value, delay }: { label: string; value: number; delay: number }) {
  const frame = useCurrentFrame();
  const rise = useRise(delay, 18);
  const width = interpolate(frame, [delay, delay + 24], [0, value], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.cubic),
  });

  return (
    <div style={{ ...rise, marginBottom: 20 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          fontFamily: FONT.mono,
          fontSize: 11,
          letterSpacing: "0.08em",
          color: COLORS.muted,
          textTransform: "uppercase",
        }}
      >
        <span>{label}</span>
        <span>{Math.round(width)}</span>
      </div>
      <div
        style={{ height: 5, marginTop: 7, borderRadius: 99, background: "rgba(255,255,255,0.07)" }}
      >
        <div
          style={{
            width: `${width}%`,
            height: "100%",
            borderRadius: 99,
            background: `linear-gradient(90deg, ${COLORS.violet}, ${COLORS.violetSoft})`,
          }}
        />
      </div>
    </div>
  );
}

function QuestionScene() {
  const frame = useCurrentFrame();
  const exit = useExit(SCENES.question.duration, 12);
  const question = "What is the minimum average monthly balance?";
  const typed = Math.floor(
    interpolate(frame, [26, 92], [0, question.length], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    }),
  );
  const answer = useRise(116, 22);
  const cursor = frame % 20 < 12 ? 1 : 0;

  return (
    <AbsoluteFill style={{ opacity: exit, alignItems: "center", justifyContent: "center" }}>
      <ConsoleFrame label="SSE · grounded">
        <div style={{ display: "grid", gridTemplateColumns: "330px 1fr", height: "100%" }}>
          <div style={{ padding: "26px 24px", borderRight: `1px solid ${COLORS.line}` }}>
            <div
              style={{
                fontFamily: FONT.mono,
                fontSize: 10,
                letterSpacing: "0.16em",
                textTransform: "uppercase",
                color: COLORS.dim,
                marginBottom: 22,
              }}
            >
              Retrieval trace
            </div>
            <RailStep label="BM25" value={92} delay={34} />
            <RailStep label="Vector cosine" value={78} delay={44} />
            <RailStep label="RRF fusion" value={86} delay={54} />
            <div
              style={{
                marginTop: 12,
                paddingTop: 18,
                borderTop: `1px solid ${COLORS.line}`,
                fontFamily: FONT.mono,
                fontSize: 11,
                lineHeight: 1.9,
                color: COLORS.dim,
              }}
            >
              <div>corpus · 19 pages</div>
              <div>chunks · 49</div>
              <div style={{ color: COLORS.mint }}>verified · citation required</div>
            </div>
          </div>
          <div style={{ padding: "30px 34px", display: "flex", flexDirection: "column" }}>
            <div
              style={{
                alignSelf: "flex-end",
                maxWidth: 760,
                padding: "14px 18px",
                borderRadius: 18,
                borderBottomRightRadius: 6,
                background: "linear-gradient(135deg, #6B4BFF, #7C5CFF)",
                fontFamily: FONT.sans,
                fontSize: 22,
                color: COLORS.ink,
              }}
            >
              {question.slice(0, typed)}
              <span style={{ opacity: cursor }}>▍</span>
            </div>
            <div style={{ ...answer, marginTop: 30, maxWidth: 880 }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  fontFamily: FONT.mono,
                  fontSize: 11,
                  letterSpacing: "0.1em",
                  textTransform: "uppercase",
                  color: COLORS.mint,
                  marginBottom: 12,
                }}
              >
                <span style={{ width: 6, height: 6, borderRadius: 99, background: COLORS.mint }} />
                answered · 0.94 confidence
              </div>
              <div
                style={{
                  fontFamily: FONT.sans,
                  fontSize: 25,
                  lineHeight: 1.55,
                  color: COLORS.inkSoft,
                }}
              >
                The standard AU Savings Account requires an average monthly balance of{" "}
                <span style={{ color: COLORS.ink, fontWeight: 700 }}>₹2,500</span> in metro branches
                and <span style={{ color: COLORS.ink, fontWeight: 700 }}>₹1,000</span> in semi-urban
                and rural branches.
              </div>
            </div>
            <div style={{ marginTop: "auto", paddingTop: 24, display: "flex", gap: 10 }}>
              {[0, 1, 2].map((index) => (
                <div
                  key={index}
                  style={{
                    height: 8,
                    flex: index === 0 ? 1 : 0.55,
                    borderRadius: 99,
                    background:
                      index === 0
                        ? `linear-gradient(90deg, ${COLORS.violet}, rgba(167,139,250,0.15))`
                        : "rgba(255,255,255,0.06)",
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      </ConsoleFrame>
    </AbsoluteFill>
  );
}

/* ── Proof ───────────────────────────────────────────────────────────────── */

const FACTS = [
  { label: "AU Savings", value: "₹2,500", detail: "metro minimum" },
  { label: "Semi-urban / rural", value: "₹1,000", detail: "minimum" },
  { label: "Digital savings", value: "₹0", detail: "average balance" },
  { label: "Shortfall charge", value: "₹100", detail: "per month" },
];

function FactChip({ fact, index }: { fact: (typeof FACTS)[number]; index: number }) {
  const frame = useCurrentFrame();
  const rise = useRise(32 + index * 9, 22);
  const settle = interpolate(frame, [64 + index * 9, 70 + index * 9], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <div
      style={{
        ...rise,
        padding: "16px 18px",
        borderRadius: 14,
        border: "1px solid rgba(167,139,250,0.28)",
        background: "rgba(124,92,255,0.07)",
        minWidth: 250,
      }}
    >
      <div
        style={{
          fontFamily: FONT.mono,
          fontSize: 10,
          letterSpacing: "0.1em",
          textTransform: "uppercase",
          color: COLORS.muted,
        }}
      >
        {fact.label}
      </div>
      <div
        style={{
          marginTop: 8,
          fontFamily: FONT.serif,
          fontSize: 45,
          lineHeight: 1,
          color: COLORS.ink,
          display: "flex",
          alignItems: "center",
          gap: 10,
        }}
      >
        {fact.value}
        <span
          style={{
            width: 16,
            height: 16,
            borderRadius: 99,
            display: "grid",
            placeItems: "center",
            background: COLORS.mint,
            color: "#052117",
            fontSize: 11,
            fontWeight: 900,
            transform: `scale(${settle})`,
          }}
        >
          ✓
        </span>
      </div>
      <div style={{ marginTop: 6, fontFamily: FONT.sans, fontSize: 12, color: COLORS.dim }}>
        {fact.detail}
      </div>
    </div>
  );
}

function ProofScene() {
  const frame = useCurrentFrame();
  const exit = useExit(SCENES.proof.duration, 12);
  const citation = useRise(86, 22);
  const bar = useRise(120, 18);
  const barFill = interpolate(frame, [124, 150], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.cubic),
  });
  const counter = Math.round(
    interpolate(frame, [124, 150], [0, 100], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    }),
  );

  return (
    <AbsoluteFill style={{ opacity: exit, alignItems: "center", justifyContent: "center" }}>
      <ConsoleFrame label="verification · deterministic">
        <div
          style={{ padding: "30px 36px", display: "flex", flexDirection: "column", height: "100%" }}
        >
          <div style={{ display: "flex", alignItems: "baseline", gap: 16 }}>
            <div
              style={{
                fontFamily: FONT.mono,
                fontSize: 11,
                letterSpacing: "0.14em",
                textTransform: "uppercase",
                color: COLORS.mint,
              }}
            >
              Key figures
            </div>
            <div style={{ fontFamily: FONT.sans, fontSize: 15, color: COLORS.dim }}>
              every number traced to a cited chunk or Fact Registry row
            </div>
          </div>

          <div style={{ display: "flex", gap: 14, marginTop: 18 }}>
            {FACTS.map((fact, index) => (
              <FactChip key={fact.label} fact={fact} index={index} />
            ))}
          </div>

          <div
            style={{
              ...citation,
              marginTop: 34,
              display: "flex",
              alignItems: "center",
              gap: 18,
              padding: "18px 20px",
              borderRadius: 14,
              border: `1px solid ${COLORS.line}`,
              background: "rgba(255,255,255,0.025)",
            }}
          >
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 10,
                display: "grid",
                placeItems: "center",
                background: "rgba(167,139,250,0.12)",
                color: COLORS.violetSoft,
                fontFamily: FONT.mono,
                fontSize: 12,
              }}
            >
              01
            </div>
            <div>
              <div
                style={{
                  fontFamily: FONT.sans,
                  fontSize: 18,
                  fontWeight: 600,
                  color: COLORS.inkSoft,
                }}
              >
                Savings Accounts — Features, Balance and Interest
              </div>
              <div style={{ marginTop: 4, fontFamily: FONT.mono, fontSize: 11, color: COLORS.dim }}>
                au.bank.in/personal-banking/accounts/savings-account · verified 10 Dec 2026
              </div>
            </div>
            <div
              style={{
                marginLeft: "auto",
                padding: "5px 10px",
                borderRadius: 6,
                border: "1px solid rgba(120,224,176,0.3)",
                color: COLORS.mint,
                fontFamily: FONT.mono,
                fontSize: 10,
                letterSpacing: "0.08em",
              }}
            >
              HTML
            </div>
          </div>

          <div
            style={{
              ...bar,
              marginTop: 22,
              display: "flex",
              alignItems: "center",
              gap: 16,
              padding: "14px 18px",
              borderRadius: 12,
              border: "1px solid rgba(120,224,176,0.28)",
              background: "rgba(120,224,176,0.06)",
            }}
          >
            <div
              style={{
                width: 26,
                height: 26,
                borderRadius: 99,
                display: "grid",
                placeItems: "center",
                background: COLORS.mint,
                color: "#052117",
                fontWeight: 900,
                fontSize: 14,
              }}
            >
              ✓
            </div>
            <div style={{ fontFamily: FONT.sans, fontSize: 18, color: COLORS.inkSoft }}>
              <strong style={{ color: COLORS.ink }}>{counter}% cited</strong> ·{" "}
              <strong style={{ color: COLORS.ink }}>{counter}% numeric match</strong> · 0 segments
              dropped
            </div>
            <div
              style={{
                marginLeft: "auto",
                width: 260,
                height: 5,
                borderRadius: 99,
                background: "rgba(255,255,255,0.08)",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  width: `${barFill}%`,
                  height: "100%",
                  background: `linear-gradient(90deg, rgba(120,224,176,0.35), ${COLORS.mint})`,
                }}
              />
            </div>
          </div>
        </div>
      </ConsoleFrame>
    </AbsoluteFill>
  );
}

/* ── Refusal ─────────────────────────────────────────────────────────────── */

function RefusalScene() {
  const frame = useCurrentFrame();
  const exit = useExit(SCENES.refusal.duration, 12);
  const question = useRise(6, 24);
  const verdict = useRise(36, 24);
  const nearest = useRise(62, 24);
  const line = useRise(24, 20);
  const hold = interpolate(frame, [30, 42], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill style={{ opacity: exit, alignItems: "center", justifyContent: "center" }}>
      <div style={{ width: 1480 }}>
        <div style={{ ...line, display: "flex", alignItems: "center", gap: 14, marginBottom: 22 }}>
          <span
            style={{
              fontFamily: FONT.mono,
              fontSize: 11,
              letterSpacing: "0.16em",
              textTransform: "uppercase",
              color: COLORS.saffron,
            }}
          >
            Integrity beat
          </span>
          <span style={{ flex: 1, height: 1, background: COLORS.line }} />
          <span style={{ fontFamily: FONT.mono, fontSize: 11, color: COLORS.dim }}>
            corpus version 2026.12.10-demo.1
          </span>
        </div>

        <div
          style={{
            ...question,
            padding: "22px 26px",
            borderRadius: 16,
            border: `1px solid ${COLORS.line}`,
            background: "rgba(255,255,255,0.03)",
            fontFamily: FONT.sans,
            fontSize: 30,
            color: COLORS.inkSoft,
          }}
        >
          “What is the annual locker fee at the Patna branch?”
        </div>

        <div
          style={{ display: "grid", gridTemplateColumns: "1.05fr 0.95fr", gap: 22, marginTop: 22 }}
        >
          <div
            style={{
              ...verdict,
              padding: "26px 28px",
              borderRadius: 16,
              border: "1px solid rgba(245,180,90,0.32)",
              background: "rgba(245,180,90,0.06)",
            }}
          >
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                fontFamily: FONT.mono,
                fontSize: 11,
                letterSpacing: "0.12em",
                textTransform: "uppercase",
                color: COLORS.saffron,
              }}
            >
              <span style={{ width: 6, height: 6, borderRadius: 99, background: COLORS.saffron }} />
              not found
            </div>
            <div
              style={{
                marginTop: 12,
                fontFamily: FONT.serif,
                fontSize: 52,
                lineHeight: 1.02,
                color: COLORS.ink,
              }}
            >
              The corpus does not
              <br />
              contain that figure.
            </div>
            <div
              style={{
                marginTop: 12,
                fontFamily: FONT.sans,
                fontSize: 17,
                lineHeight: 1.55,
                color: COLORS.muted,
                opacity: hold,
              }}
            >
              So Sahaj does not guess. It shows the nearest official pages and stops.
            </div>
          </div>

          <div
            style={{
              ...nearest,
              padding: "26px 28px",
              borderRadius: 16,
              border: `1px solid ${COLORS.line}`,
              background: "rgba(255,255,255,0.025)",
            }}
          >
            <div
              style={{
                fontFamily: FONT.mono,
                fontSize: 10,
                letterSpacing: "0.14em",
                textTransform: "uppercase",
                color: COLORS.dim,
              }}
            >
              Nearest official pages
            </div>
            {[
              ["Branch locator", "Find the Patna branch and its services"],
              ["Schedule of charges", "Published fees, where a figure exists"],
            ].map(([title, sub], index) => (
              <div
                key={title}
                style={{
                  marginTop: 14,
                  padding: "14px 16px",
                  borderRadius: 10,
                  border: `1px solid ${COLORS.line}`,
                  background: "rgba(0,0,0,0.25)",
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                }}
              >
                <span
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: 6,
                    display: "grid",
                    placeItems: "center",
                    background: "rgba(167,139,250,0.14)",
                    color: COLORS.violetSoft,
                    fontFamily: FONT.mono,
                    fontSize: 10,
                  }}
                >
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div>
                  <div style={{ fontFamily: FONT.sans, fontSize: 15, color: COLORS.inkSoft }}>
                    {title}
                  </div>
                  <div style={{ fontFamily: FONT.sans, fontSize: 12, color: COLORS.dim }}>
                    {sub}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div
          style={{
            marginTop: 26,
            fontFamily: FONT.serif,
            fontSize: 38,
            fontStyle: "italic",
            color: COLORS.saffron,
            opacity: interpolate(frame, [78, 96], [0, 1], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
            }),
          }}
        >
          Cannot-find is a feature.
        </div>
      </div>
    </AbsoluteFill>
  );
}

/* ── End card ────────────────────────────────────────────────────────────── */

function EndScene() {
  const frame = useCurrentFrame();
  const mark = useRise(2, 22);
  const tagline = useRise(10, 18);
  const disclaimer = useRise(20, 12);
  const glow = interpolate(frame, [0, 40], [0.25, 0.55], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", textAlign: "center" }}>
      <div
        style={{
          position: "absolute",
          width: 900,
          height: 500,
          borderRadius: "50%",
          background: `radial-gradient(circle, rgba(124,92,255,${glow}), transparent 70%)`,
          filter: "blur(40px)",
        }}
      />
      <div
        style={{ ...mark, position: "relative", display: "flex", alignItems: "center", gap: 20 }}
      >
        <div
          style={{
            width: 58,
            height: 58,
            borderRadius: 29,
            background: `conic-gradient(from 210deg, ${COLORS.mint}, ${COLORS.saffron}, ${COLORS.violet}, ${COLORS.mint})`,
          }}
        />
        <div style={{ fontFamily: FONT.serif, fontSize: 96, color: COLORS.ink, lineHeight: 1 }}>
          Sahaj
        </div>
      </div>
      <div
        style={{
          ...tagline,
          position: "relative",
          marginTop: 24,
          fontFamily: FONT.sans,
          fontSize: 30,
          color: COLORS.inkSoft,
        }}
      >
        Trust-first answers for AU Bank.
      </div>
      <div
        style={{
          ...disclaimer,
          position: "relative",
          marginTop: 44,
          fontFamily: FONT.mono,
          fontSize: 12,
          letterSpacing: "0.06em",
          color: COLORS.dim,
          maxWidth: 760,
          lineHeight: 1.7,
        }}
      >
        DEMO SNAPSHOT · ILLUSTRATIVE FIGURES · NOT AFFILIATED WITH AU SMALL FINANCE BANK
        <br />
        AUREKA 2026 · BUILT WITH A GROUNDED RETRIEVAL AND VERIFICATION PIPELINE
      </div>
    </AbsoluteFill>
  );
}

/* ── Film ────────────────────────────────────────────────────────────────── */

export function SahajPromo() {
  return (
    <AbsoluteFill style={{ background: COLORS.bg, overflow: "hidden" }}>
      <Field />
      <Sequence from={SCENES.promise.from} durationInFrames={SCENES.promise.duration}>
        <PromiseScene />
      </Sequence>
      <Sequence from={SCENES.question.from} durationInFrames={SCENES.question.duration}>
        <QuestionScene />
      </Sequence>
      <Sequence from={SCENES.proof.from} durationInFrames={SCENES.proof.duration}>
        <ProofScene />
      </Sequence>
      <Sequence from={SCENES.refusal.from} durationInFrames={SCENES.refusal.duration}>
        <RefusalScene />
      </Sequence>
      <Sequence from={SCENES.end.from} durationInFrames={SCENES.end.duration}>
        <EndScene />
      </Sequence>
    </AbsoluteFill>
  );
}

/* Keep the composition honest at the type level. */
export const PROMO_DURATION = FILM.durationInFrames;
