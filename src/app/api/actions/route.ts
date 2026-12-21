// The queue the runner drains after people have decided.
//
// GET  /api/actions?status=queued   list follow-ups
// POST /api/actions                 report progress: { id, status }
//
// Signed by the runner, same scheme as /api/ingest. A GET signs an empty body.
// The route hands over decisions already made and records progress. It sends
// nothing itself.

import { NextResponse } from "next/server";
import { getActionKind, listActions, updateActionStatus } from "@/lib/db";
import { authenticateRunner, fail, readBody } from "@/lib/http";
import { ACTION_KINDS } from "@/lib/types";
import type { ActionStatus } from "@/lib/types";

const FILTERS = ["queued", "picked_up", "completed", "failed", "all"] as const;
const REPORTABLE = ["picked_up", "completed", "failed"] as const;

export async function GET(req: Request): Promise<NextResponse> {
  const bindings = await authenticateRunner(req, "");
  if (bindings instanceof NextResponse) return bindings;
  const status = new URL(req.url).searchParams.get("status") ?? "queued";
  if (!(FILTERS as readonly string[]).includes(status)) return fail(400, "Unknown status filter");
  const rows = await listActions(bindings.db, status as ActionStatus | "all");
  return NextResponse.json({ ok: true, data: rows }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request): Promise<NextResponse> {
  const rawBody = await readBody(req);
  if (rawBody instanceof NextResponse) return rawBody;
  const bindings = await authenticateRunner(req, rawBody);
  if (bindings instanceof NextResponse) return bindings;

  let body: { id?: unknown; status?: unknown };
  try {
    body = JSON.parse(rawBody) as { id?: unknown; status?: unknown };
  } catch {
    return fail(422, "Body is not JSON");
  }
  const { id, status } = body;
  if (typeof id !== "string" || id === "") return fail(422, "Missing action id");
  if (typeof status !== "string" || !(REPORTABLE as readonly string[]).includes(status)) {
    return fail(422, "status must be picked_up, completed or failed");
  }

  const kind = await getActionKind(bindings.db, id);
  if (kind === null) return fail(404, "Action not found");
  // An action of a kind this version doesn't know is never acknowledged.
  if (!(ACTION_KINDS as readonly string[]).includes(kind)) return fail(422, "Unknown action kind", "UNKNOWN_ACTION_KIND");

  const moved = await updateActionStatus(bindings.db, id, status as (typeof REPORTABLE)[number]);
  if (!moved) return fail(409, "The action has already moved past that status", "ALREADY_MOVED");
  return NextResponse.json({ ok: true, data: { id, status } }, { headers: { "Cache-Control": "no-store" } });
}
