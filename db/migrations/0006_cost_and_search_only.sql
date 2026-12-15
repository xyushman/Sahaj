-- A degraded turn that returns ranked official pages instead of generated prose.
-- It is a distinct outcome, not a handoff and not a refusal.
ALTER TYPE verdict ADD VALUE IF NOT EXISTS 'search_only';

-- Per-turn costs can sit below one micro-dollar, so keep more precision.
ALTER TABLE messages ALTER COLUMN est_cost_usd TYPE numeric(14, 8);

-- Cheap access to the cost dashboard: assistant turns in the last 30 days.
CREATE INDEX IF NOT EXISTS messages_assistant_created_idx
  ON messages (created_at DESC)
  WHERE role = 'assistant';
