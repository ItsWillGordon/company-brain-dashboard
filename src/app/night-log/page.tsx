// Night log: one row per job per night, as sent by the runner from its ledger.

import { StatusBadge } from "@/components/StatusBadge";
import { getBindings, listRuns } from "@/lib/db";
import { formatTime } from "@/lib/format";
import { requirePageSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function NightLogPage() {
  await requirePageSession();
  const bindings = getBindings();
  const runs = bindings ? await listRuns(bindings.db, 200).catch(() => []) : [];

  return (
    <main className="main">
      <div className="page-head">
        <h1>Night log</h1>
        <p>What the night engine did. Every job ends as a pull request a person reviews, or as a reason it didn&apos;t.</p>
      </div>
      {runs.length === 0 ? (
        <div className="empty">
          {bindings ? "No runs recorded yet." : "No database bound, so there is nothing to show."} Runs arrive when the
          brain repo&apos;s publish script posts its ledger to <code>/api/ingest</code>.
        </div>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Started</th>
              <th>Job</th>
              <th>Status</th>
              <th>Model</th>
              <th>Turns</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((run) => (
              <tr key={run.id}>
                <td>{formatTime(run.start)}</td>
                <td>{run.job}</td>
                <td>
                  <StatusBadge status={run.status} />
                </td>
                <td>{run.model ?? ""}</td>
                <td>{run.max_turns}</td>
                <td>
                  {run.pr_url ? (
                    <a href={run.pr_url} target="_blank" rel="noopener noreferrer">
                      Pull request
                    </a>
                  ) : (
                    <span className="muted">{run.error ?? run.branch ?? ""}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
