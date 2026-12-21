// Shared types. Every other module imports these, so the shapes are defined once.

// ─── Graph ────────────────────────────────────────────────────────────────────
// The graph is built in the company-brain repo by scripts/build-graph.mjs.

export const NODE_TYPES = [
  "department",
  "person",
  "project",
  "playbook",
  "meeting",
  "reference",
  "skill",
  "job",
] as const;

export type NodeType = (typeof NODE_TYPES)[number];

export interface GraphNode {
  id: string;
  type: NodeType;
  label: string;
  /** Force-directed layout position */
  x: number;
  y: number;
  /** Org-chart layout position */
  hx: number;
  hy: number;
  size: number;
  dept: string | null;
  /** Path of the source note in the brain repo, or null for a department */
  path: string | null;
  excerpt: string;
  tags: string[];
}

export interface GraphEdge {
  source: string;
  target: string;
  /** mentions, owned_by, uses, in_dept, related, attended_by */
  kind: string;
  weight: number;
}

export interface GraphMeta {
  counts: {
    nodes: number;
    edges: number;
    byType: Record<string, number>;
    byEdgeKind: Record<string, number>;
  };
  unresolvedLinks?: number;
  generatedBy?: string;
}

export interface GraphDoc {
  nodes: GraphNode[];
  edges: GraphEdge[];
  meta: GraphMeta;
}

// ─── Session ──────────────────────────────────────────────────────────────────

export interface AppSession {
  user: {
    email: string;
    name: string | null;
    image: string | null;
  };
  /** True when the session comes from local demo mode, with no sign-in */
  demo: boolean;
}

// ─── D1 rows (column names match the SQL) ─────────────────────────────────────

export const RUN_STATUSES = [
  "success",
  "no-changes",
  "failed",
  "gate-violation",
  "tampered",
  "push-failed",
  "pushed-no-pr",
  "skipped-budget",
  "invalid",
] as const;

export type RunStatus = (typeof RUN_STATUSES)[number];

/** One night job, as written to the ledger by the brain repo's night engine */
export interface RunRow {
  id: string;
  run_id: string;
  job: string;
  date: string;
  start: string;
  end: string | null;
  model: string | null;
  max_turns: number;
  branch: string | null;
  pr_url: string | null;
  status: RunStatus;
  error: string | null;
}

/** What kind of draft is waiting: a message to someone, a document, or a change to something live. */
export const APPROVAL_TYPES = ["message", "document", "change"] as const;
export type ApprovalType = (typeof APPROVAL_TYPES)[number];
export type ApprovalStatus = "pending" | "approved" | "rejected" | "expired";

export interface ApprovalRow {
  id: string;
  created_at: string;
  run_id: string | null;
  project: string | null;
  type: ApprovalType;
  title: string;
  /** Link to the draft itself. Only https links are stored. */
  deep_link: string | null;
  status: ApprovalStatus;
  /** Email from the session. Never taken from a request body. */
  decided_by: string | null;
  decided_at: string | null;
  comment: string | null;
}

/** What the runner is asked to do after a decision. Set by the server only. */
export const ACTION_KINDS = ["approve_draft", "reject_draft"] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];
export type ActionStatus = "queued" | "picked_up" | "completed" | "failed";

export interface ActionRow {
  id: string;
  approval_id: string;
  action_kind: ActionKind;
  status: ActionStatus;
  picked_up_at: string | null;
  completed_at: string | null;
}

// ─── Ingest ───────────────────────────────────────────────────────────────────

export type RunInput = Omit<RunRow, "id">;
export type ApprovalInput = Pick<ApprovalRow, "run_id" | "project" | "type" | "title" | "deep_link">;

export type IngestPayload =
  | { kind: "graph.update"; graph: GraphDoc }
  | { kind: "run.finish"; run: RunInput }
  | { kind: "approval.create"; approval: ApprovalInput }
  | { kind: "prune" };
