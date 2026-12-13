import type { ReactNode } from "react";

/**
 * Sahaj mark: an answer held between its sources. The brackets are the page
 * the answer came from; the red dot is the answer itself. Drawn on a 24-unit
 * grid so the same file works at 16px in a tab and at 32px in the sidebar.
 */
export function LogoMark({ size = 24 }: { size?: number }): ReactNode {
  return (
    <svg
      className="logo-mark"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M8.4 3.9H4.1v16.2h4.3" />
      <path d="M15.6 3.9h4.3v16.2h-4.3" />
      <circle cx="12" cy="12" r="2.7" />
    </svg>
  );
}

export function Logo({ size = 26 }: { size?: number }): ReactNode {
  return (
    <span className="logo">
      <LogoMark size={size} />
      <strong>Sahaj</strong>
    </span>
  );
}
