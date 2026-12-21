-- D1 (SQLite) schema.
-- Local:    npx wrangler d1 migrations apply BRAIN_DB --local
-- Deployed: through your host's database tools, or the same command with --remote.
--
-- Ids are UUIDs made in application code. Times are ISO 8601 text in UTC.
-- The app stores statuses and pointers only. Note text stays in the brain repo.

-- One row per night job, sent by the runner after each night.
CREATE TABLE IF NOT EXISTS runs (
  id         TEXT PRIMARY KEY,
  run_id     TEXT NOT NULL,              -- the night's id, shared by its jobs
  job        TEXT NOT NULL,
  date       TEXT NOT NULL,              -- YYYY-MM-DD
  start      TEXT NOT NULL,
  end        TEXT,
  model      TEXT,
  max_turns  INTEGER NOT NULL DEFAULT 0,
  branch     TEXT,
  pr_url     TEXT,
  status     TEXT NOT NULL
               CHECK (status IN ('success', 'no-changes', 'failed', 'gate-violation', 'tampered',
                                 'push-failed', 'pushed-no-pr', 'skipped-budget', 'invalid')),
  error      TEXT CHECK (length(error) <= 200),
  UNIQUE (run_id, job)
);
CREATE INDEX IF NOT EXISTS idx_runs_start ON runs (start DESC);

-- Drafts waiting for a person. The app records the decision. It sends nothing.
CREATE TABLE IF NOT EXISTS approvals (
  id          TEXT PRIMARY KEY,
  created_at  TEXT NOT NULL,
  run_id      TEXT,
  project     TEXT,
  type        TEXT NOT NULL
                CHECK (type IN ('message', 'document', 'change')),
  title       TEXT NOT NULL CHECK (length(title) <= 200),
  deep_link   TEXT,                      -- https link to the draft itself
  status      TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'approved', 'rejected', 'expired')),
  decided_by  TEXT,                      -- from the session, never from a request body
  decided_at  TEXT,
  comment     TEXT CHECK (length(comment) <= 200)
);
CREATE INDEX IF NOT EXISTS idx_approvals_status ON approvals (status, created_at DESC);

-- Follow-ups the runner collects from GET /api/actions after a decision.
CREATE TABLE IF NOT EXISTS actions (
  id            TEXT PRIMARY KEY,
  approval_id   TEXT NOT NULL REFERENCES approvals (id),
  status        TEXT NOT NULL DEFAULT 'queued'
                  CHECK (status IN ('queued', 'picked_up', 'completed', 'failed')),
  picked_up_at  TEXT,
  completed_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_actions_status ON actions (status);

-- Each signed request carries a nonce that may be used once.
CREATE TABLE IF NOT EXISTS nonces (
  value    TEXT PRIMARY KEY,
  seen_at  TEXT NOT NULL
);

-- Append-only record of decisions and ingests.
CREATE TABLE IF NOT EXISTS audit_log (
  id      TEXT PRIMARY KEY,
  ts      TEXT NOT NULL,
  actor   TEXT NOT NULL,                 -- a person's email, or "runner"
  action  TEXT NOT NULL,
  target  TEXT,
  detail  TEXT CHECK (length(detail) <= 200)
);
CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_log (ts DESC);
