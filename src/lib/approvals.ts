// The rules of the approval queue, with no database or framework imports.
//
// An approval is a record of a person's decision. Nothing in this app sends,
// publishes or merges. After a decision, an action is queued for the runner,
// and a person still presses send on the draft itself.

import type { ActionKind } from "./types.ts";

export const MAX_COMMENT_LENGTH = 200;

export type Decision = "approve" | "reject";

export interface DecisionBody {
  id: string;
  decision: Decision;
  comment: string | null;
}

export type DecisionParse = { ok: true; body: DecisionBody } | { ok: false; error: string };

/** Checks the body of POST /api/approvals. Who decided is never read from it. */
export function parseDecisionBody(input: unknown): DecisionParse {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, error: "body must be an object" };
  }
  const { id, decision, comment } = input as Record<string, unknown>;
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "missing or invalid id" };
  if (decision !== "approve" && decision !== "reject") {
    return { ok: false, error: "decision must be approve or reject" };
  }
  if (comment !== undefined && comment !== null && typeof comment !== "string") {
    return { ok: false, error: "comment must be text" };
  }
  if (typeof comment === "string" && comment.length > MAX_COMMENT_LENGTH) {
    return { ok: false, error: `comment is longer than ${MAX_COMMENT_LENGTH} characters` };
  }
  const trimmed = typeof comment === "string" ? comment.trim() : "";
  return { ok: true, body: { id, decision, comment: trimmed === "" ? null : trimmed } };
}

/**
 * The action queued for the runner follows from the decision alone. It is
 * never supplied by the browser, so a request can't ask for an action the
 * server doesn't know.
 */
export function deriveActionKind(decision: Decision): ActionKind {
  switch (decision) {
    case "approve":
      return "approve_draft";
    case "reject":
      return "reject_draft";
  }
}

export function statusFor(decision: Decision): "approved" | "rejected" {
  return decision === "approve" ? "approved" : "rejected";
}

/** Cuts text to fit a capped column, marking that it was cut. */
export function capText(value: string | null | undefined, max = 200): string | null {
  if (!value) return null;
  return value.length > max ? `${value.slice(0, max - 3)}...` : value;
}

// ─── Retention ────────────────────────────────────────────────────────────────

export const RETENTION_DAYS = {
  nonces: 2,
  audit_log: 45,
  runs: 120,
  pending_approvals: 21,
} as const;

// ─── Action progress ──────────────────────────────────────────────────────────

/**
 * The statuses an action may be in before it moves to `to`. Progress only
 * goes forward: a finished action can't be picked up again.
 */
export function allowedPrevious(to: "picked_up" | "completed" | "failed"): readonly string[] {
  return to === "picked_up" ? ["queued"] : ["queued", "picked_up"];
}

/**
 * Cut-off timestamps for the prune job, in the same ISO format the rows are
 * stored in, so a plain string comparison in SQL is correct.
 */
export function retentionCutoffs(now: Date): Record<keyof typeof RETENTION_DAYS, string> {
  const cutoff = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
  return {
    nonces: cutoff(RETENTION_DAYS.nonces),
    audit_log: cutoff(RETENTION_DAYS.audit_log),
    runs: cutoff(RETENTION_DAYS.runs),
    pending_approvals: cutoff(RETENTION_DAYS.pending_approvals),
  };
}
