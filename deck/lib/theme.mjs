/**
 * theme.mjs — palette, type, and layout primitives for the Sahaj deck.
 * All geometry is in inches on a 13.333 x 7.5 canvas (16:9).
 * Everything is native PowerPoint geometry; nothing is a screenshot.
 */

export const W = 13.333;
export const H = 7.5;
export const M = 0.55;
export const CW = W - M * 2;

export const C = {
  ink: "0B1220",
  ink2: "101A2B",
  navy: "15243B",
  navy2: "1D2F4A",
  paper: "F7F4EC",
  paper2: "F0EADD",
  white: "FFFFFF",
  red: "C8102E",
  redDark: "9B0B22",
  redSoft: "F5E3E5",
  gold: "A9761F",
  goldSoft: "F2E6C9",
  teal: "0E6B6B",
  tealSoft: "DCEBE8",
  blue: "2E5A8A",
  blueSoft: "E1E8F1",
  text: "19212E",
  muted: "5C6573",
  muted2: "8B929C",
  line: "D6CEBD",
  lineSoft: "E7E0D2",
  darkLine: "2B3B55",
  darkMuted: "93A0B4",
  darkText: "E9E4D8",
  green: "1E7A4C",
};

export const F = {
  sans: "Segoe UI",
  serif: "Georgia",
  mono: "Consolas",
};

export function makeTools(pptx) {
  const T = { C, F, W, H, M, CW };

  T.slide = (dark = false) => {
    const s = pptx.addSlide();
    s.background = { color: dark ? C.ink : C.paper };
    return s;
  };

  /* ── text ─────────────────────────────────────────────────────────────── */

  T.txt = (s, text, x, y, w, h, o = {}) => {
    const opts = {
      x, y, w, h,
      margin: 0,
      fontFace: o.font ?? (o.serif ? F.serif : o.mono ? F.mono : F.sans),
      fontSize: o.size ?? 10.5,
      color: o.color ?? C.text,
      bold: o.bold ?? false,
      italic: o.italic ?? false,
      align: o.align ?? "left",
      valign: o.valign ?? "top",
      charSpacing: o.tracking ?? 0,
      lineSpacingMultiple: o.lh ?? 1.0,
      isTextBox: true,
      wrap: true,
    };
    return s.addText(text, opts);
  };

  /** runs: [{ t, ...style }] */
  T.runs = (s, runs, x, y, w, h, o = {}) => {
    const arr = runs.map((r) => ({
      text: r.t,
      options: {
        fontFace: r.font ?? o.font ?? (r.serif ? F.serif : r.mono ? F.mono : F.sans),
        fontSize: r.size ?? o.size ?? 10.5,
        color: r.color ?? o.color ?? C.text,
        bold: r.bold ?? o.bold ?? false,
        italic: r.italic ?? false,
        charSpacing: r.tracking ?? o.tracking ?? 0,
        breakLine: r.break ?? false,
      },
    }));
    return s.addText(arr, {
      x, y, w, h,
      margin: 0,
      align: o.align ?? "left",
      valign: o.valign ?? "top",
      lineSpacingMultiple: o.lh ?? 1.0,
      isTextBox: true,
      wrap: true,
    });
  };

  /* ── shapes ───────────────────────────────────────────────────────────── */

  T.rect = (s, x, y, w, h, o = {}) =>
    s.addShape(o.radius ? pptx.ShapeType.roundRect : pptx.ShapeType.rect, {
      x, y, w, h,
      rectRadius: o.radius ?? undefined,
      fill: o.fill === null
        ? { color: C.white, transparency: 100 }
        : { color: o.fill ?? C.white, transparency: o.fillTransparency ?? 0 },
      line: o.line === null
        ? { color: C.white, transparency: 100 }
        : { color: o.line ?? C.line, width: o.lw ?? 0.75, dashType: o.dash ?? "solid" },
      shadow: o.shadow
        ? { type: "outer", color: "000000", opacity: o.shadowOpacity ?? 0.12, blur: 14, offset: 2, angle: 90 }
        : undefined,
    });

  T.hline = (s, x, y, w, color = C.line, lw = 0.75) =>
    s.addShape(pptx.ShapeType.rect, {
      x, y, w, h: Math.max(lw / 72, 0.005),
      fill: { color },
      line: { color, width: 0 },
    });

  T.vline = (s, x, y, h, color = C.line, lw = 0.75) =>
    s.addShape(pptx.ShapeType.rect, {
      x, y, w: Math.max(lw / 72, 0.005), h,
      fill: { color },
      line: { color, width: 0 },
    });

  T.arrow = (s, x1, y1, x2, y2, o = {}) => {
    const x = Math.min(x1, x2);
    const y = Math.min(y1, y2);
    const w = Math.max(Math.abs(x2 - x1), 0.001);
    const h = Math.max(Math.abs(y2 - y1), 0.001);
    return s.addShape(pptx.ShapeType.line, {
      x, y, w, h,
      flipH: x2 < x1,
      flipV: y2 < y1,
      line: {
        color: o.color ?? C.muted2,
        width: o.width ?? 1,
        beginArrowType: o.beginArrow ?? "none",
        endArrowType: o.endArrow ?? "triangle",
        dashType: o.dash ?? "solid",
      },
    });
  };

  /* ── furniture ────────────────────────────────────────────────────────── */

  T.header = (s, { num, kicker, title, sub, dark = false, right }) => {
    const fg = dark ? C.paper : C.text;
    const mut = dark ? C.darkMuted : C.muted;
    T.txt(s, `${num}  —  ${kicker}`, M, 0.44, 9.4, 0.22, {
      size: 7.5, bold: true, color: dark ? C.gold : C.red, tracking: 2.2,
    });
    if (right) {
      T.txt(s, right, W - M - 4.4, 0.44, 4.4, 0.22, {
        size: 6.8, color: mut, align: "right", tracking: 1.1,
      });
    }
    T.txt(s, title, M, 0.71, 11.9, 0.6, {
      size: 24.5, serif: true, color: fg, lh: 0.95,
    });
    if (sub) {
      T.txt(s, sub, M, 1.34, 11.9, 0.28, { size: 9.2, color: mut, lh: 1.0 });
    }
    T.hline(s, M, sub ? 1.66 : 1.52, CW, dark ? C.darkLine : C.line, 0.75);
    return sub ? 1.82 : 1.68;
  };

  T.footer = (s, { num, dark = false, label } = {}) => {
    const mut = dark ? C.darkMuted : C.muted2;
    T.hline(s, M, 7.08, CW, dark ? C.darkLine : C.lineSoft, 0.5);
    T.txt(s, label ?? "Sahaj — search that shows its receipts", M, 7.145, 7.2, 0.17, {
      size: 6.6, color: mut, tracking: 0.35,
    });
    T.txt(s, "AUreka 2026 · Idea phase", W / 2 - 1.5, 7.145, 3.0, 0.17, {
      size: 6.6, color: mut, align: "center", tracking: 0.9,
    });
    if (num) {
      T.txt(s, `${String(num).padStart(2, "0")} / 10`, W - M - 1.2, 7.145, 1.2, 0.17, {
        size: 6.6, color: mut, align: "right", tracking: 0.9,
      });
    }
  };

  T.tag = (s, text, x, y, w, o = {}) => {
    const h = o.h ?? 0.23;
    T.rect(s, x, y, w, h, {
      fill: o.fill ?? C.redSoft,
      line: o.line ?? null,
      radius: o.radius,
    });
    T.txt(s, text, x + 0.05, y + 0.02, w - 0.1, h - 0.03, {
      size: o.size ?? 6.9,
      bold: o.bold ?? true,
      color: o.color ?? C.red,
      align: o.align ?? "center",
      tracking: o.tracking ?? 0.7,
      valign: "middle",
    });
  };

  T.bullets = (s, items, x, y, w, o = {}) => {
    const gap = o.gap ?? 0.26;
    items.forEach((it, i) => {
      T.rect(s, x, y + i * gap + 0.075, 0.052, 0.052, {
        fill: o.mark ?? C.red,
        line: null,
      });
      T.txt(s, it, x + 0.16, y + i * gap, w - 0.16, o.h ?? gap, {
        size: o.size ?? 8.8,
        color: o.color ?? C.text,
        lh: o.lh ?? 1.0,
        valign: "top",
      });
    });
  };

  T.notes = (s, text) => s.addNotes(text);

  return T;
}
