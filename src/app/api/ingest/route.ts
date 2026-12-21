// POST /api/ingest. Machine to machine: no session, a signed request from the
// runner. Order of checks: size, signature and timestamp, nonce, then shape.
//
//   200 { ok: true, kind }      400 stale timestamp      401 bad signature
//   409 nonce already used      413 too large            422 bad payload
//   503 not configured

import { NextResponse } from "next/server";
import { insertApproval, prune, putGraph, upsertRun, writeAudit } from "@/lib/db";
import { authenticateRunner, fail, readBody } from "@/lib/http";
import { parseIngestPayload } from "@/lib/ingest";

export async function POST(req: Request): Promise<NextResponse> {
  const rawBody = await readBody(req);
  if (rawBody instanceof NextResponse) return rawBody;

  const bindings = await authenticateRunner(req, rawBody);
  if (bindings instanceof NextResponse) return bindings;
  const { db, kv } = bindings;

  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return fail(422, "Body is not JSON");
  }
  const parsed = parseIngestPayload(json);
  if (!parsed.ok) return fail(422, parsed.error);
  const payload = parsed.payload;

  try {
    switch (payload.kind) {
      case "graph.update":
        await putGraph(kv, payload.graph);
        await writeAudit(db, "runner", "graph.update", "kv:graph:latest",
          `nodes=${payload.graph.nodes.length} edges=${payload.graph.edges.length}`);
        break;
      case "run.finish":
        await upsertRun(db, payload.run);
        await writeAudit(db, "runner", "run.finish", `run:${payload.run.run_id}`,
          `job=${payload.run.job} status=${payload.run.status}`);
        break;
      case "approval.create": {
        const id = await insertApproval(db, payload.approval);
        await writeAudit(db, "runner", "approval.create", `approval:${id}`, `type=${payload.approval.type}`);
        break;
      }
      case "prune":
        await prune(db);
        await writeAudit(db, "runner", "prune", null, null);
        break;
    }
  } catch (e) {
    console.error("[ingest] failed to store payload:", e instanceof Error ? e.message : "unknown error");
    return fail(500, "Could not store the payload");
  }
  return NextResponse.json({ ok: true, kind: payload.kind }, { headers: { "Cache-Control": "no-store" } });
}
