export const COLORS = {
  bg: "#06080F",
  panel: "#0B0F18",
  panel2: "#0E1420",
  ink: "#F4F5F0",
  inkSoft: "#D8DCE5",
  muted: "#9AA1B2",
  dim: "#6B7280",
  violet: "#7C5CFF",
  violetSoft: "#A78BFA",
  mint: "#78E0B0",
  saffron: "#F5B45A",
  rose: "#F2879B",
  line: "rgba(255,255,255,0.10)",
} as const;

export const FONT = {
  serif: '"Instrument Serif", "Iowan Old Style", "Palatino Linotype", Georgia, serif',
  sans: '"Manrope", "Segoe UI Variable", "Segoe UI", system-ui, sans-serif',
  mono: '"Cascadia Code", "SFMono-Regular", Consolas, "Liberation Mono", monospace',
} as const;

export const FILM = {
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 900,
} as const;
