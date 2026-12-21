#!/usr/bin/env node
// Run after "next build". Reads the middleware patterns Next compiled and
// checks that every page and API path of the app is covered by them, so the
// session gate and the security headers can't silently miss a path.
//
// This exists because a pattern that looked right in the source once left the
// app's root page outside the middleware.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const MUST_MATCH = [
  "/app",
  "/app/graph",
  "/app/approvals",
  "/app/night-log",
  "/app/signin",
  "/app/api/graph",
  "/app/api/approvals",
  "/app/api/actions",
  "/app/api/ingest",
  "/app/api/health",
  "/app/api/auth/callback/google",
  "/app/some/page/that/does/not/exist",
];

let manifest;
try {
  manifest = JSON.parse(readFileSync(join(root, ".next", "server", "middleware-manifest.json"), "utf8"));
} catch {
  console.error("check-gate: no build found. Run: npm run build");
  process.exit(2);
}

const matchers = Object.values(manifest.middleware ?? {}).flatMap((m) => m.matchers ?? []);
const patterns = matchers.map((m) => new RegExp(m.regexp));
if (patterns.length === 0) {
  console.error("check-gate: FAIL, the build has no middleware at all");
  process.exit(1);
}

const missed = MUST_MATCH.filter((path) => !patterns.some((re) => re.test(path)));
for (const path of MUST_MATCH) console.log(`${missed.includes(path) ? "MISS " : "ok   "} ${path}`);
if (missed.length > 0) {
  console.error(`check-gate: FAIL, ${missed.length} path(s) are outside the middleware`);
  process.exit(1);
}
console.log("check-gate: every path goes through the middleware");
