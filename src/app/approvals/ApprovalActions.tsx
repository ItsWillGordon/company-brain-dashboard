"use client";

// Approve and reject buttons for one draft. Who decided is taken from the
// session on the server. Nothing here says who the user is.

import { useState } from "react";
import { MAX_COMMENT_LENGTH } from "@/lib/approvals";
import { BASE_PATH } from "@/lib/guards";

export function ApprovalActions({ approvalId }: { approvalId: string }) {
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function decide(decision: "approve" | "reject") {
    setBusy(true);
    setError(null);
    try {
      // fetch() does not add the base path the way next/link does.
      const res = await fetch(`${BASE_PATH}/api/approvals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: approvalId, decision, comment: comment.trim() || undefined }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
      setDone(decision === "approve" ? "approved" : "rejected");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed");
    } finally {
      setBusy(false);
    }
  }

  if (done) return <div className="muted">Decision recorded: {done}.</div>;

  return (
    <div className="stack">
      <textarea
        rows={2}
        value={comment}
        maxLength={MAX_COMMENT_LENGTH}
        onChange={(e) => setComment(e.target.value)}
        placeholder="Comment (optional)"
        aria-label="Comment"
        disabled={busy}
      />
      <div className="row">
        <button type="button" className="btn approve" disabled={busy} onClick={() => decide("approve")}>
          Approve
        </button>
        <button type="button" className="btn reject" disabled={busy} onClick={() => decide("reject")}>
          Reject
        </button>
        <span className="muted">A person still sends or publishes the draft.</span>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
