// Approval queue. Lists drafts waiting for a person and the recent decisions.
// Approving records a decision. It does not send anything.

import { StatusBadge } from "@/components/StatusBadge";
import { getBindings, listApprovals } from "@/lib/db";
import { formatTime } from "@/lib/format";
import { safeHttpsUrl } from "@/lib/guards";
import type { ApprovalRow } from "@/lib/types";
import { ApprovalActions } from "./ApprovalActions";
import { requirePageSession } from "@/lib/session";

export const dynamic = "force-dynamic";

const TYPE_LABELS: Record<string, string> = {
  message: "Message draft",
  document: "Document",
  change: "Change to something live",
};

function DraftLink({ item }: { item: ApprovalRow }) {
  // Checked on the way in and again on the way out.
  const href = safeHttpsUrl(item.deep_link);
  if (!href) return null;
  return (
    <a className="btn" href={href} target="_blank" rel="noopener noreferrer">
      Open the draft
    </a>
  );
}

export default async function ApprovalsPage() {
  await requirePageSession();
  const bindings = getBindings();
  const all = bindings ? await listApprovals(bindings.db, "all", 50).catch(() => []) : [];
  const pending = all.filter((a) => a.status === "pending");
  const decided = all.filter((a) => a.status !== "pending").slice(0, 20);

  return (
    <main className="main">
      <div className="page-head">
        <h1>Approvals</h1>
        <p>Drafts waiting for a person. Approving records your decision. You still send or publish the draft yourself.</p>
      </div>

      <h2>Pending ({pending.length})</h2>
      {pending.length === 0 ? (
        <div className="empty">{bindings ? "Nothing is waiting." : "No database bound, so there is nothing to show."}</div>
      ) : (
        <div className="stack">
          {pending.map((item) => (
            <div className="card stack" key={item.id}>
              <div className="row">
                <span className="badge info">{TYPE_LABELS[item.type] ?? item.type}</span>
                {item.project && <span className="badge">{item.project}</span>}
                <span className="spacer" />
                <DraftLink item={item} />
              </div>
              <strong>{item.title}</strong>
              <div className="muted">
                Created {formatTime(item.created_at)}
                {item.run_id ? `, run ${item.run_id}` : ""}
              </div>
              <ApprovalActions approvalId={item.id} />
            </div>
          ))}
        </div>
      )}

      {decided.length > 0 && (
        <>
          <h2 className="gap-above">Recent decisions</h2>
          <table>
            <thead>
              <tr>
                <th>Draft</th>
                <th>Decision</th>
                <th>By</th>
                <th>When</th>
                <th>Comment</th>
              </tr>
            </thead>
            <tbody>
              {decided.map((item) => (
                <tr key={item.id}>
                  <td>{item.title}</td>
                  <td>
                    <StatusBadge status={item.status} />
                  </td>
                  <td>{item.decided_by ?? ""}</td>
                  <td>{formatTime(item.decided_at)}</td>
                  <td>{item.comment ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </main>
  );
}
