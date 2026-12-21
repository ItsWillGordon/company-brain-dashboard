// Overview: what is in the graph, what is waiting for a person, and how the
// last night went.

import Link from "next/link";
import { StatusBadge } from "@/components/StatusBadge";
import { countPendingApprovals, getBindings, getStoredGraph, listRuns } from "@/lib/db";
import { formatTime } from "@/lib/format";
import { sampleGraph } from "@/lib/sample-graph";
import { requirePageSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function OverviewPage() {
  await requirePageSession();
  const bindings = getBindings();
  const stored = bindings ? await getStoredGraph(bindings.kv).catch(() => null) : null;
  const graph = stored ?? sampleGraph;
  const pending = bindings ? await countPendingApprovals(bindings.db).catch(() => null) : null;
  const runs = bindings ? await listRuns(bindings.db, 50).catch(() => []) : [];
  const lastNight = runs.length > 0 ? runs.filter((r) => r.run_id === runs[0]?.run_id) : [];

  return (
    <main className="main">
      <div className="page-head">
        <h1>Overview</h1>
        <p>One team, one shared repo. This page shows what has been sent to the app&apos;s ingest route.</p>
      </div>

      <div className="grid">
        <div className="card">
          <h2>Knowledge graph</h2>
          <div className="big">{graph.meta.counts.nodes}</div>
          <div className="sub">
            notes, skills and jobs, joined by {graph.meta.counts.edges} links.{" "}
            {stored ? "Received through /api/ingest." : "Bundled sample."}
          </div>
          <p className="sub">
            <Link href="/graph">Open the graph</Link>
          </p>
        </div>
        <div className="card">
          <h2>Waiting for a person</h2>
          <div className="big">{pending ?? "0"}</div>
          <div className="sub">{pending === null ? "No database bound." : "drafts in the approval queue."}</div>
          <p className="sub">
            <Link href="/approvals">Open the queue</Link>
          </p>
        </div>
        <div className="card">
          <h2>Last night</h2>
          {lastNight.length === 0 ? (
            <div className="sub">No runs recorded yet.</div>
          ) : (
            <div className="stack">
              {lastNight.map((run) => (
                <div className="row" key={run.id}>
                  <StatusBadge status={run.status} />
                  <span>{run.job}</span>
                </div>
              ))}
              <div className="muted">{formatTime(lastNight[0]?.start)}</div>
            </div>
          )}
          <p className="sub">
            <Link href="/night-log">Open the night log</Link>
          </p>
        </div>
      </div>

      <div className="card">
        <h2>What is in the graph</h2>
        <div className="row">
          {Object.entries(graph.meta.counts.byType).map(([type, count]) => (
            <span className="badge" key={type}>
              {type} {count}
            </span>
          ))}
        </div>
      </div>
    </main>
  );
}
