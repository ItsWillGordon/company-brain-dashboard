// GET  /api/approvals   list approvals (session)
// POST /api/approvals   record a decision (session)
//
// This route writes a decision to the database and queues a follow-up for the
// runner. It makes no outbound call of any kind. A person still sends or
// publishes the draft itself.

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { deriveActionKind, parseDecisionBody, statusFor } from "@/lib/approvals";
import { getSession } from "@/lib/auth";
import { decideApproval, getApproval, getBindings, listApprovals, writeAudit } from "@/lib/db";
import { sameOrigin } from "@/lib/guards";
import { fail, readBody } from "@/lib/http";
import type { ApprovalStatus } from "@/lib/types";

const FILTERS = ["pending", "approved", "rejected", "expired", "all"] as const;

export async function GET(req: NextRequest): Promise<NextResponse> {
  if (!(await getSession(req.headers))) return fail(401, "Unauthorized");
  const status = req.nextUrl.searchParams.get("status") ?? "pending";
  if (!(FILTERS as readonly string[]).includes(status)) return fail(400, "Unknown status filter");
  const bindings = getBindings();
  if (!bindings) return fail(503, "Database is not bound");
  const rows = await listApprovals(bindings.db, status as ApprovalStatus | "all");
  return NextResponse.json({ ok: true, data: rows }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const session = await getSession(req.headers);
  if (!session) return fail(401, "Unauthorized");

  // A decision changes state, so it must come from this site's own pages.
  if (!sameOrigin(req.headers.get("origin"), req.headers.get("host"), req.headers.get("x-forwarded-host"))) {
    return fail(403, "Cross-site request refused");
  }

  const rawBody = await readBody(req);
  if (rawBody instanceof NextResponse) return rawBody;
  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return fail(400, "Body is not JSON");
  }
  const parsed = parseDecisionBody(json);
  if (!parsed.ok) return fail(400, parsed.error);
  const { id, decision, comment } = parsed.body;

  const bindings = getBindings();
  if (!bindings) return fail(503, "Database is not bound");
  const { db } = bindings;

  try {
    const approval = await getApproval(db, id);
    if (!approval) return fail(404, "Approval not found");
    if (approval.status !== "pending") return fail(409, `Already ${approval.status}`, "ALREADY_DECIDED");

    const status = statusFor(decision);
    // Who decided comes from the session. The request body has no say in it.
    const recorded = await decideApproval(db, id, status, session.user.email, comment, deriveActionKind(decision));
    if (!recorded) return fail(409, "Someone else decided this a moment ago", "ALREADY_DECIDED");

    await writeAudit(db, session.user.email, `approval.${decision}`, `approval:${id}`, `type=${approval.type}`);
    return NextResponse.json({ ok: true, data: { id, status } }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[approvals] failed to record decision:", e instanceof Error ? e.message : "unknown error");
    return fail(500, "Could not record the decision");
  }
}
