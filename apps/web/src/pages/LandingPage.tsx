import { useCallback, useState, type ReactNode } from "react";
import { Nav } from "../components/Nav";
import { Hero } from "../components/Hero";
import { Console, type ConsoleSeed } from "../components/Console";
import { Coverage } from "../components/Coverage";
import { HowItWorks } from "../components/HowItWorks";
import { Trust } from "../components/Trust";
import { Build } from "../components/Build";
import { Closing } from "../components/Closing";
import { useWorkspace } from "../lib/workspace";

export function LandingPage(): ReactNode {
  const [seed, setSeed] = useState<ConsoleSeed | null>(null);
  const { addQuery } = useWorkspace();

  const ask = useCallback((question: string, lang = "en") => {
    setSeed({ question, lang, nonce: Date.now() });
    window.setTimeout(() => {
      document.getElementById("console")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 40);
  }, []);

  return (
    <>
      <a className="skip-link" href="#console">
        Skip to the console
      </a>
      <Nav />
      <main>
        <Hero onAsk={ask} />
        <Console seed={seed} onRecord={addQuery} />
        <Coverage onAsk={ask} />
        <HowItWorks />
        <Trust />
        <Build />
        <Closing onAsk={ask} />
      </main>
    </>
  );
}
