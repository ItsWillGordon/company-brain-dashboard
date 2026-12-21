// Every database and key-value call in the app lives here. Server only.
//
// Bindings (names match wrangler.json): D1 as BRAIN_DB, KV as BRAIN_KV.
// The database holds statuses and pointers. The notes themselves stay in the
// brain repo.

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { allowedPrevious, capText, retentionCutoffs } from "./approvals.ts";
import { parseGraphDoc } from "./graph.ts";
import type {
  ActionKind,
  ActionStatus,
  ApprovalInput,
  ApprovalRow,
  ApprovalStatus,
  GraphDoc,
  RunInput,
  RunRow,
} from "./types.ts";

export interface Bindings {
  db: D1Database;
  kv: KVNamespace;
}

/**
 * The bindings, or null when the app runs without them (for example a plain
 * build with no wrangler state). Pages show an empty state in that case.
 */
export function getBindings(): Bindings | null {
  try {
    const env = getCloudflareContext().env as unknown as Record<string, unknown>;
    const db = env["BRAIN_DB"] as D1Database | undefined;
    const kv = env["BRAIN_KV"] as KVNamespace | undefined;
    return db && kv ? { db, kv } : null;
  } catch {
    return null;
  }
}

const now = () => new Date().toISOString();

// ─── Graph (KV) ───────────────────────────────────────────────────────────────

const GRAPH_KEY = "graph:latest";

export async function getStoredGraph(kv: KVNamespace): Promise<GraphDoc | null> {
  const raw = await kv.get(GRAPH_KEY, "text");
  if (!raw) return null;
  try {
    const parsed = parseGraphDoc(JSON.parse(raw));
    return parsed.ok ? parsed.graph : null;
  } catch {
    return null;
  }
}

export async function putGraph(kv: KVNamespace, graph: GraphDoc): Promise<void> {
  await kv.put(GRAPH_KEY, JSON.stringify(graph));
}

// ─── Replay protection ────────────────────────────────────────────────────────

/**
 * Records a nonce. Returns false when it was already there, which means the
 * request is a replay. One statement, so two copies of the same request
 * arriving together can't both pass.
 */
export async function claimNonce(db: D1Database, nonce: string): Promise<boolean> {
  const result = await db
    .prepare("INSERT OR IGNORE INTO nonces (value, seen_at) VALUES (?, ?)")
    .bind(nonce, now())
    .run();
  return (result.meta.changes ?? 0) === 1;
}

// ─── Audit log ────────────────────────────────────────────────────────────────

export async function writeAudit(
  db: D1Database,
  actor: string,
  action: string,
  target: string | null,
  detail: string | null
): Promise<void> {
  await db
    .prepare("INSERT INTO audit_log (id, ts, actor, action, target, detail) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), now(), actor, action, target, capText(detail))
    .run();
}

// ─── Runs ─────────────────────────────────────────────────────────────────────

const RUN_COLS = "id, run_id, job, date, start, end, model, max_turns, branch, pr_url, status, error";

export async function listRuns(db: D1Database, limit = 100): Promise<RunRow[]> {
  const result = await db.prepare(`SELECT ${RUN_COLS} FROM runs ORDER BY start DESC LIMIT ?`).bind(limit).all<RunRow>();
  return result.results ?? [];
}

/** One row per job per night: the same run_id and job replaces the earlier row. */
export async function upsertRun(db: D1Database, run: RunInput): Promise<void> {
  await db
    .prepare(
      `INSERT INTO runs (id, run_id, job, date, start, end, model, max_turns, branch, pr_url, status, error)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(run_id, job) DO UPDATE SET
         end = excluded.end, model = excluded.model, max_turns = excluded.max_turns,
         branch = excluded.branch, pr_url = excluded.pr_url, status = excluded.status, error = excluded.error`
    )
    .bind(
      crypto.randomUUID(), run.run_id, run.job, run.date, run.start, run.end, run.model,
      run.max_turns, run.branch, run.pr_url, run.status, capText(run.error)
    )
    .run();
}

// ─── Approvals ────────────────────────────────────────────────────────────────

const APPROVAL_COLS =
  "id, created_at, run_id, project, type, title, deep_link, status, decided_by, decided_at, comment";

export async function listApprovals(
  db: D1Database,
  status: ApprovalStatus | "all",
  limit = 100
): Promise<ApprovalRow[]> {
  const result =
    status === "all"
      ? await db.prepare(`SELECT ${APPROVAL_COLS} FROM approvals ORDER BY created_at DESC LIMIT ?`).bind(limit).all<ApprovalRow>()
      : await db
          .prepare(`SELECT ${APPROVAL_COLS} FROM approvals WHERE status = ? ORDER BY created_at DESC LIMIT ?`)
          .bind(status, limit)
          .all<ApprovalRow>();
  return result.results ?? [];
}

export async function countPendingApprovals(db: D1Database): Promise<number> {
  const row = await db.prepare("SELECT COUNT(*) AS n FROM approvals WHERE status = 'pending'").first<{ n: number }>();
  return row?.n ?? 0;
}

export async function getApproval(db: D1Database, id: string): Promise<ApprovalRow | null> {
  return (await db.prepare(`SELECT ${APPROVAL_COLS} FROM approvals WHERE id = ?`).bind(id).first<ApprovalRow>()) ?? null;
}

export async function insertApproval(db: D1Database, input: ApprovalInput): Promise<string> {
  const id = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO approvals (id, created_at, run_id, project, type, title, deep_link, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`
    )
    .bind(id, now(), input.run_id, input.project, input.type, input.title, input.deep_link)
    .run();
  return id;
}

/**
 * Records a decision and queues the follow-up for the runner, in one batch
 * that D1 applies as a single transaction. The update only touches a row that
 * is still pending, and the action is only inserted if that update is the one
 * that decided it, so two people deciding at once can't both win and a
 * decision can't be left without its action. Returns false when someone else
 * got there first.
 */
export async function decideApproval(
  db: D1Database,
  id: string,
  status: "approved" | "rejected",
  decidedBy: string,
  comment: string | null,
  actionKind: ActionKind
): Promise<boolean> {
  const decidedAt = now();
  const [updated] = await db.batch([
    db
      .prepare("UPDATE approvals SET status = ?, decided_by = ?, decided_at = ?, comment = ? WHERE id = ? AND status = 'pending'")
      .bind(status, decidedBy, decidedAt, capText(comment), id),
    db
      .prepare(
        `INSERT INTO actions (id, approval_id, action_kind, status)
         SELECT ?, id, ?, 'queued' FROM approvals
          WHERE id = ? AND status = ? AND decided_by = ? AND decided_at = ?
            AND NOT EXISTS (SELECT 1 FROM actions WHERE approval_id = ?)`
      )
      .bind(crypto.randomUUID(), actionKind, id, status, decidedBy, decidedAt, id),
  ]);
  return (updated?.meta.changes ?? 0) === 1;
}

// ─── Actions (the queue the runner drains) ────────────────────────────────────

export interface QueuedAction {
  id: string;
  approval_id: string;
  action_kind: string;
  status: ActionStatus;
  picked_up_at: string | null;
  completed_at: string | null;
  approval_type: string;
  project: string | null;
  deep_link: string | null;
  title: string;
}

export async function listActions(db: D1Database, status: ActionStatus | "all"): Promise<QueuedAction[]> {
  const select = `SELECT ac.id, ac.approval_id, ac.action_kind, ac.status, ac.picked_up_at, ac.completed_at,
                         ap.type AS approval_type, ap.project, ap.deep_link, ap.title
                    FROM actions ac JOIN approvals ap ON ap.id = ac.approval_id`;
  const result =
    status === "all"
      ? await db.prepare(`${select} ORDER BY ac.rowid LIMIT 200`).all<QueuedAction>()
      : await db.prepare(`${select} WHERE ac.status = ? ORDER BY ac.rowid LIMIT 200`).bind(status).all<QueuedAction>();
  return result.results ?? [];
}

export async function getActionKind(db: D1Database, id: string): Promise<string | null> {
  const row = await db.prepare("SELECT action_kind FROM actions WHERE id = ?").bind(id).first<{ action_kind: string }>();
  return row?.action_kind ?? null;
}

/**
 * Moves an action forward. Returns false when it is not in a status that may
 * move to the new one, for example a completed action reported as picked up.
 */
export async function updateActionStatus(
  db: D1Database,
  id: string,
  status: Exclude<ActionStatus, "queued">
): Promise<boolean> {
  const from = allowedPrevious(status);
  const stamp = now();
  const result = await db
    .prepare(
      `UPDATE actions SET status = ?,
         picked_up_at = COALESCE(picked_up_at, ?),
         completed_at = ?
       WHERE id = ? AND status IN (${from.map(() => "?").join(", ")})`
    )
    .bind(status, stamp, status === "picked_up" ? null : stamp, id, ...from)
    .run();
  return (result.meta.changes ?? 0) === 1;
}

// ─── Retention ────────────────────────────────────────────────────────────────

export async function prune(db: D1Database): Promise<void> {
  const cutoff = retentionCutoffs(new Date());
  await db.batch([
    db.prepare("DELETE FROM nonces WHERE seen_at < ?").bind(cutoff.nonces),
    db.prepare("DELETE FROM audit_log WHERE ts < ?").bind(cutoff.audit_log),
    db.prepare("DELETE FROM runs WHERE start < ?").bind(cutoff.runs),
    db.prepare("UPDATE approvals SET status = 'expired' WHERE status = 'pending' AND created_at < ?").bind(
      cutoff.pending_approvals
    ),
  ]);
}
