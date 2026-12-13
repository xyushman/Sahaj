import { useMemo, type ReactNode } from "react";
import { Console } from "../../components/Console";
import { PageHead, StatusPill } from "../../components/app/parts";
import { useRouter } from "../../lib/router";
import { useWorkspace } from "../../lib/workspace";

export function AskPage(): ReactNode {
  const { addQuery, health } = useWorkspace();
  const { search } = useRouter();
  const question = new URLSearchParams(search).get("q");
  const seed = useMemo(
    () => (question ? { question, lang: "en", nonce: Date.now() } : null),
    [question],
  );

  return (
    <div className="page page--ask">
      <PageHead
        title="Ask Sahaj"
        lead="Answers come only from indexed AU Bank pages. Every figure is checked, and every answer carries its source."
        meta={
          <>
            <StatusPill tone="good">Grounded</StatusPill>
            <span>English · हिंदी · Hinglish</span>
            <span>{health?.corpus?.pages ?? 19} indexed pages</span>
            <span>No login, no transactions</span>
          </>
        }
      />

      <Console variant="app" seed={seed} onRecord={addQuery} />
    </div>
  );
}
