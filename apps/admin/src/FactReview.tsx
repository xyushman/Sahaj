import { useEffect, useState } from "react";
import { getFactReview, reviewConflict, reviewFact, type FactCandidate } from "./api";

const label = (value: string) => value.replaceAll("_", " ");

function Evidence({ fact }: { fact: FactCandidate }) {
  return (
    <>
      <a href={fact.url} target="_blank" rel="noreferrer">
        {fact.value}
      </a>
      {fact.qualifier && <> · {fact.qualifier}</>}
      <small className="rowhint">{fact.evidence}</small>
      {(fact.effectiveFrom || fact.effectiveTo) && (
        <small className="rowhint">
          Effective {fact.effectiveFrom ?? "—"} to {fact.effectiveTo ?? "—"}
        </small>
      )}
    </>
  );
}

export function FactReview({
  activeId,
  onReview,
}: {
  activeId: string | null;
  onReview: () => void;
}) {
  const [result, setResult] = useState<Awaited<ReturnType<typeof getFactReview>> | null>(null);
  const [selection, setSelection] = useState("");
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let alive = true;
    setResult(null);
    if (activeId) {
      void getFactReview()
        .then((data) => {
          if (alive) {
            setResult(data);
            setError("");
          }
        })
        .catch((cause: unknown) => {
          if (alive) setError(String(cause));
        });
    }
    return () => {
      alive = false;
    };
  }, [activeId, revision]);

  async function apply(action: () => Promise<unknown>) {
    if (!note.trim() || pending) return;
    setPending(true);
    setError("");
    try {
      await action();
      setNote("");
      setSelection("");
      setRevision((value) => value + 1);
      onReview();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPending(false);
    }
  }

  if (!activeId) return null;
  const standalone = result?.[0].facts.filter((fact) => !fact.hasConflict) ?? [];
  const conflicts = result?.[1].conflicts ?? [];
  const disabled = pending || !note.trim();
  return (
    <section className="card" aria-labelledby="fact-review-title">
      <div className="cardactions">
        <h2 id="fact-review-title">Fact review</h2>
      </div>
      {error && (
        <p role="alert" className="notice notice--bad">
          {error}
        </p>
      )}
      {result && !standalone.length && !conflicts.length && (
        <p className="lede">No facts or conflicts awaiting review.</p>
      )}
      {result && (standalone.length > 0 || conflicts.length > 0) && (
        <label className="field">
          Review note
          <input
            value={note}
            maxLength={500}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Explain how you verified the source"
          />
        </label>
      )}
      {conflicts.map((conflict) => (
        <fieldset key={conflict.id} className="card">
          <legend>
            {label(conflict.product)} · {label(conflict.attribute)} · {conflict.status}
          </legend>
          {conflict.facts.map((fact) => (
            <div key={fact.id}>
              <label>
                <input
                  type="radio"
                  name={conflict.id}
                  checked={selection === fact.id}
                  onChange={() => setSelection(fact.id)}
                />{" "}
                Use this value
              </label>{" "}
              <Evidence fact={fact} />
            </div>
          ))}
          <div className="cardactions">
            <button
              className="solid solid--small"
              type="button"
              disabled={disabled || !conflict.facts.some(({ id }) => id === selection)}
              onClick={() =>
                void apply(() =>
                  reviewConflict(conflict.id, {
                    status: "resolved",
                    acceptedFactId: selection,
                    note,
                  }),
                )
              }
            >
              Resolve with selected value
            </button>
            <button
              className="solid solid--small"
              type="button"
              disabled={disabled}
              onClick={() =>
                void apply(() => reviewConflict(conflict.id, { status: "false_positive", note }))
              }
            >
              Mark as false positive
            </button>
          </div>
        </fieldset>
      ))}
      {standalone.length > 0 && (
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Product</th>
                <th>Attribute</th>
                <th>Source evidence</th>
                <th>Decision</th>
              </tr>
            </thead>
            <tbody>
              {standalone.map((fact) => (
                <tr key={fact.id}>
                  <td>{label(fact.product)}</td>
                  <td>{label(fact.attribute)}</td>
                  <td>
                    <Evidence fact={fact} />
                  </td>
                  <td>
                    <div className="cardactions">
                      <button
                        className="solid solid--small"
                        type="button"
                        disabled={disabled}
                        onClick={() => void apply(() => reviewFact(fact.id, "ok", note))}
                      >
                        Approve
                      </button>
                      <button
                        className="solid solid--small"
                        type="button"
                        disabled={disabled}
                        onClick={() => void apply(() => reviewFact(fact.id, "rejected", note))}
                      >
                        Reject
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
