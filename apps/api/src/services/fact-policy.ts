// All callers alias facts as f. Public consumers share the same review and
// effective-date rules even when a request pins an older index version.
export const UNRESOLVED_FACT = `EXISTS (
  SELECT 1 FROM conflicts k
   WHERE k.index_version = f.index_version AND k.status IN ('open', 'acknowledged')
     AND k.fact_ids @> ARRAY[f.id]
)`;

export const PUBLIC_FACT = `f.status = 'ok'
  AND (f.effective_from IS NULL OR f.effective_from <= CURRENT_DATE)
  AND (f.effective_to IS NULL OR f.effective_to >= CURRENT_DATE)
  AND NOT ${UNRESOLVED_FACT}`;

// Suppress passages with a known disagreement or a rejected claim. The
// source inventory remains available for review, including the original text.
export const PUBLIC_PASSAGE = `NOT EXISTS (
  SELECT 1 FROM facts f WHERE f.chunk_id = c.id AND f.evidence_text IS NOT NULL
    AND (f.status = 'rejected' OR f.effective_to < CURRENT_DATE OR ${UNRESOLVED_FACT})
)`;
