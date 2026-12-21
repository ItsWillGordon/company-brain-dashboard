#!/usr/bin/env node
// Signs a payload the way the brain repo's runner does and posts it to /api/ingest.
//
//   node scripts/send-ingest.mjs demo             post demo data: the sample graph, two runs, two drafts
//   node scripts/send-ingest.mjs payload.json     post one payload from a file
//
// Settings (environment, or .env.local in this folder):
//   INGEST_SECRET   the shared secret, the same value the app has
//   BRAIN_APP_URL   where the app is mounted, default http://localhost:3000/app
//
// The secret is never printed. In real use the brain repo sends these itself,
// with scripts/publish-to-dashboard.mjs.

import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { HEADER_NONCE, HEADER_SIGNATURE, HEADER_TIMESTAMP, signRequest } from "../src/lib/hmac.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ROUTE = "/api/ingest";

function fromEnvFile(name) {
  const file = join(root, ".env.local");
  if (!existsSync(file)) return undefined;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const m = /^([A-Z_]+)=(.*)$/.exec(line.trim());
    if (m && m[1] === name) return m[2];
  }
  return undefined;
}

const secret = process.env.INGEST_SECRET ?? fromEnvFile("INGEST_SECRET");
const base = (process.env.BRAIN_APP_URL ?? "http://localhost:3000/app").replace(/\/+$/, "");

async function send(payload) {
  const body = JSON.stringify(payload);
  const timestamp = String(Date.now());
  const nonce = randomUUID();
  const res = await fetch(`${base}${ROUTE}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      [HEADER_TIMESTAMP]: timestamp,
      [HEADER_NONCE]: nonce,
      [HEADER_SIGNATURE]: await signRequest(secret, { method: "POST", path: ROUTE, timestamp, nonce, body }),
    },
    body,
    signal: AbortSignal.timeout(15_000),
  });
  const text = (await res.text()).slice(0, 200);
  console.log(`${res.status}  ${payload.kind}  ${text}`);
  return res.ok;
}

function demoPayloads() {
  const graph = JSON.parse(readFileSync(join(root, "data", "graph.sample.json"), "utf8"));
  const run = { run_id: "night-20261221-4242", date: "2026-12-21" };
  return [
    { kind: "graph.update", graph },
    {
      kind: "run.finish",
      run: {
        ...run, job: "broken-links", start: "2026-12-21T08:00:04Z", end: "2026-12-21T08:01:40Z", model: "haiku",
        max_turns: 10, branch: "night/20261221-broken-links", status: "success",
        pr_url: "https://git.example.com/northfield/company-brain/pull/12",
      },
    },
    {
      kind: "run.finish",
      run: {
        ...run, job: "weekly-digest", start: "2026-12-21T08:01:41Z", end: "2026-12-21T08:03:02Z", model: "sonnet",
        max_turns: 15, branch: "night/20261221-weekly-digest", status: "no-changes",
      },
    },
    {
      kind: "approval.create",
      approval: {
        type: "message", project: "riverbend-library-report", run_id: null,
        title: "Reply to Riverbend Library about the second proof",
        deep_link: "https://mail.example.com/drafts/demo-1",
      },
    },
    {
      kind: "approval.create",
      approval: {
        type: "change", project: "fernhill-coop-website", run_id: null,
        title: "Fernhill Co-op events page, first draft",
        deep_link: "https://site.example.com/drafts/demo-2",
      },
    },
  ];
}

const arg = process.argv[2];
if (!arg) {
  console.error("usage: node scripts/send-ingest.mjs demo | <payload.json>");
  process.exit(2);
}
if (!secret) {
  console.error("INGEST_SECRET is not set. Put it in the environment or in .env.local.");
  process.exit(2);
}

const payloads = arg === "demo" ? demoPayloads() : [JSON.parse(readFileSync(arg, "utf8"))];
let failed = 0;
for (const payload of payloads) {
  try {
    if (!(await send(payload))) failed++;
  } catch (e) {
    failed++;
    console.error(`failed  ${payload.kind}  ${e instanceof Error ? e.message : "request failed"}`);
  }
}
process.exit(failed === 0 ? 0 : 1);
