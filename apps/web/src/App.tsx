import { useCallback, useState, type ReactNode } from "react";
import { Nav } from "./components/Nav";
import { Hero } from "./components/Hero";
import { Console, type ConsoleSeed } from "./components/Console";
import { HowItWorks } from "./components/HowItWorks";
import { Receipts } from "./components/Receipts";
import { Trust } from "./components/Trust";
import { Build } from "./components/Build";
import { Closing } from "./components/Closing";

export default function App(): ReactNode {
  const [seed, setSeed] = useState<ConsoleSeed | null>(null);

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
        <Hero onAsk={ask} onOpenConsole={() => ask("What documents do I need to open a savings account?", "en")} />
        <Console seed={seed} />
        <HowItWorks />
        <Receipts />
        <Trust />
        <Build />
        <Closing onAsk={ask} />
      </main>
    </>
  );
}
