import type { ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { FALLBACK_SOURCES, questionForPage } from "../data/showcase";
import { Reveal, SectionHeading } from "./ui";

export function Coverage({
  onAsk,
}: {
  onAsk: (question: string, lang: string) => void;
}): ReactNode {
  return (
    <section className="section" id="coverage">
      <div className="shell">
        <SectionHeading
          title="What you can ask about"
          lead="The demo index covers accounts, deposits, cards, loans and digital banking. Pick a page to carry a matching question into the console."
        />

        <div className="coverage-grid">
          {FALLBACK_SOURCES.map((page, index) => {
            const question = questionForPage(page);
            return (
              <Reveal delay={Math.min(index * 0.03, 0.18)} key={page.id}>
                <button
                  type="button"
                  className="coverage-card"
                  onClick={() => onAsk(question, "en")}
                >
                  <span className="coverage-card__section">{page.section}</span>
                  <h3>{page.title.split("—")[0]?.trim()}</h3>
                  <p>{page.summary}</p>
                  <span className="coverage-card__foot">
                    <span>
                      {page.chunks} passages · {page.pageType.toUpperCase()}
                    </span>
                    <ArrowUpRight size={14} />
                  </span>
                </button>
              </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}
