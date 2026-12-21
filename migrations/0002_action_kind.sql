-- Adds a typed action kind to the queue.
--
-- The first version of the queue stored the words "approved" and "rejected"
-- as the thing to do, which told the runner nothing about what action was
-- meant. The kind is set by the server from the decision and checked here.

ALTER TABLE actions ADD COLUMN action_kind TEXT NOT NULL DEFAULT 'approve_draft'
  CHECK (action_kind IN ('approve_draft', 'reject_draft'));

CREATE INDEX IF NOT EXISTS idx_actions_kind ON actions (action_kind);
