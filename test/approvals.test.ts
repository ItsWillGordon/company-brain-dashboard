import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { allowedPrevious, capText, deriveActionKind, MAX_COMMENT_LENGTH, parseDecisionBody, retentionCutoffs, statusFor } from "../src/lib/approvals.ts";
import { MAX_BODY_BYTES, parseIngestPayload, readLimited } from "../src/lib/ingest.ts";
import { ACTION_KINDS, APPROVAL_TYPES, RUN_STATUSES } from "../src/lib/types.ts";

const ID = "3f2b8c1e-5d4a-4b6f-9a7e-0c1d2e3f4a5b";

test("a decision body is checked field by field", () => {
  assert.deepEqual(parseDecisionBody({ id: ID, decision: "approve", comment: "  looks right  " }), {
    ok: true,
    body: { id: ID, decision: "approve", comment: "looks right" },
  });
  assert.deepEqual(parseDecisionBody({ id: ID, decision: "reject" }), { ok: true, body: { id: ID, decision: "reject", comment: null } });
  for (const bad of [
    null,
    [],
    "approve",
    { decision: "approve" },
    { id: "1; DROP TABLE approvals", decision: "approve" },
    { id: ID, decision: "publish" },
    { id: ID, decision: "approve", comment: 5 },
    { id: ID, decision: "approve", comment: "x".repeat(MAX_COMMENT_LENGTH + 1) },
  ]) {
    assert.equal(parseDecisionBody(bad).ok, false, JSON.stringify(bad));
  }
});

test("who decided can't be set from the body", () => {
  const parsed = parseDecisionBody({ id: ID, decision: "approve", decided_by: "someone@else.example", action_kind: "request_rerun" });
  assert.ok(parsed.ok);
  assert.deepEqual(Object.keys(parsed.body).sort(), ["comment", "decision", "id"]);
});

test("the queued action follows from the decision and is always a known kind", () => {
  assert.equal(deriveActionKind("approve"), "approve_draft");
  assert.equal(deriveActionKind("reject"), "reject_draft");
  assert.ok(ACTION_KINDS.includes(deriveActionKind("approve")));
  assert.equal(statusFor("approve"), "approved");
  assert.equal(statusFor("reject"), "rejected");
});

test("capped text fits the column", () => {
  assert.equal(capText(null), null);
  assert.equal(capText(""), null);
  assert.equal(capText("short"), "short");
  const capped = capText("y".repeat(500));
  assert.equal(capped?.length, 200);
  assert.ok(capped?.endsWith("..."));
});

test("retention cut-offs are ISO times that compare correctly as text", () => {
  const now = new Date("2026-12-21T12:00:00.000Z");
  const cutoffs = retentionCutoffs(now);
  assert.deepEqual(cutoffs, {
    nonces: "2026-12-19T12:00:00.000Z",
    audit_log: "2026-11-06T12:00:00.000Z",
    runs: "2026-08-23T12:00:00.000Z",
    pending_approvals: "2026-11-30T12:00:00.000Z",
  });
  // A row stored an hour after the cut-off must sort after it as a string.
  assert.ok("2026-12-19T13:00:00.000Z" > cutoffs.nonces);
  assert.ok("2026-12-19T11:00:00.000Z" < cutoffs.nonces);
});

const run = { run_id: "night-20261221-4242", job: "broken-links", date: "2026-12-21", start: "2026-12-21T07:30:04Z", status: "success" };

test("ingest accepts each kind it knows", () => {
  const graph = parseIngestPayload({ kind: "graph.update", graph: { nodes: [], edges: [] } });
  assert.ok(graph.ok);
  const finished = parseIngestPayload({ kind: "run.finish", run: { ...run, end: "2026-12-21T07:31:40Z", model: "haiku", max_turns: 10, pr_url: "https://git.example.com/pull/12" } });
  assert.ok(finished.ok && finished.payload.kind === "run.finish");
  assert.equal(finished.payload.run.pr_url, "https://git.example.com/pull/12");
  const approval = parseIngestPayload({ kind: "approval.create", approval: { type: "message", title: "Reply to the museum", project: "lakeside" } });
  assert.ok(approval.ok && approval.payload.kind === "approval.create");
  assert.deepEqual(approval.payload.approval, { run_id: null, project: "lakeside", type: "message", title: "Reply to the museum", deep_link: null });
  assert.deepEqual(parseIngestPayload({ kind: "prune" }), { ok: true, payload: { kind: "prune" } });
});

test("ingest refuses bad shapes instead of storing them", () => {
  for (const bad of [
    null,
    "prune",
    {},
    { kind: "vault.delete" },
    { kind: "graph.update" },
    { kind: "graph.update", graph: { nodes: [{ id: "a" }], edges: [] } },
    { kind: "run.finish" },
    { kind: "run.finish", run: { ...run, run_id: "" } },
    { kind: "run.finish", run: { ...run, date: "21/12/2026" } },
    { kind: "run.finish", run: { ...run, start: "this morning" } },
    { kind: "run.finish", run: { ...run, status: "great" } },
    { kind: "run.finish", run: { ...run, end: "later" } },
    { kind: "approval.create", approval: { type: "message" } },
    { kind: "approval.create", approval: { type: "message", title: "t".repeat(201) } },
    { kind: "approval.create", approval: { type: "wire-transfer", title: "Pay" } },
  ]) {
    assert.equal(parseIngestPayload(bad).ok, false, JSON.stringify(bad)?.slice(0, 60));
  }
});

test("links that are not https are dropped on the way in", () => {
  const finished = parseIngestPayload({ kind: "run.finish", run: { ...run, pr_url: "javascript:alert(1)", max_turns: -4, error: "e".repeat(900) } });
  assert.ok(finished.ok && finished.payload.kind === "run.finish");
  assert.equal(finished.payload.run.pr_url, null);
  assert.equal(finished.payload.run.max_turns, 0);
  assert.equal(finished.payload.run.error?.length, 200);
  const approval = parseIngestPayload({ kind: "approval.create", approval: { type: "change", title: "Home page", deep_link: "data:text/html,x" } });
  assert.ok(approval.ok && approval.payload.kind === "approval.create");
  assert.equal(approval.payload.approval.deep_link, null);
});

test("an action only moves forward", () => {
  assert.deepEqual(allowedPrevious("picked_up"), ["queued"]);
  assert.ok(!allowedPrevious("picked_up").includes("completed"), "a finished action is not picked up again");
  assert.deepEqual(allowedPrevious("completed"), ["queued", "picked_up"]);
  assert.ok(!allowedPrevious("failed").includes("completed"));
});

test("a body is read up to the limit in bytes, and no further", async () => {
  const stream = (chunks: string[]) =>
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
        controller.close();
      },
    });
  assert.equal(await readLimited(stream(["hel", "lo"]), 5), "hello");
  assert.equal(await readLimited(stream(["hel", "lo!"]), 5), null);
  assert.equal(await readLimited(null, 5), "");
  // Two characters, six bytes: the limit counts bytes.
  assert.equal(await readLimited(stream(["\u20ac\u20ac"]), 5), null);
  assert.equal(await readLimited(stream(["\u20ac\u20ac"]), 6), "\u20ac\u20ac");
  assert.equal(MAX_BODY_BYTES, 2 * 1024 * 1024);
});

test("the schema allows exactly the values the code uses", () => {
  const sql = readFileSync(new URL("../migrations/0001_init.sql", import.meta.url), "utf8")
    + readFileSync(new URL("../migrations/0002_action_kind.sql", import.meta.url), "utf8");
  const listed = (column: string) => {
    const m = new RegExp(`CHECK \\(${column} IN \\(([^)]*)\\)`).exec(sql.replace(/\s+/g, " "));
    assert.ok(m, column);
    return (m[1] ?? "").split(",").map((v) => v.trim().replace(/'/g, "")).sort();
  };
  assert.deepEqual(listed("type"), [...APPROVAL_TYPES].sort());
  assert.deepEqual(listed("action_kind"), [...ACTION_KINDS].sort());
  assert.deepEqual(listed("status").length > 0, true);
  for (const status of RUN_STATUSES) assert.ok(sql.includes(`'${status}'`), status);
});
