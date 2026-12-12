import { motion } from "motion/react";
import type { ReactNode } from "react";

export function Reveal({
  children,
  delay = 0,
  className = "",
  as = "div",
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
  as?: "div" | "section" | "li";
}): ReactNode {
  const props = {
    className,
    initial: { opacity: 0, y: 10 },
    whileInView: { opacity: 1, y: 0 },
    viewport: { once: true, margin: "-6% 0px" },
    transition: { duration: 0.45, delay, ease: [0.22, 1, 0.36, 1] as const },
  };

  if (as === "li") {
    return <motion.li {...props}>{children}</motion.li>;
  }

  if (as === "section") {
    return <motion.section {...props}>{children}</motion.section>;
  }

  return <motion.div {...props}>{children}</motion.div>;
}

export function SectionHeading({ title, lead }: { title: ReactNode; lead?: string }): ReactNode {
  return (
    <div className="section-head">
      <h2>{title}</h2>
      {lead ? <p>{lead}</p> : null}
    </div>
  );
}
