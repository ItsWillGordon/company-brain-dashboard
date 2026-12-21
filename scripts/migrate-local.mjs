#!/usr/bin/env node
// Applies migrations/*.sql, in order, to the local D1 database that "next dev"
// uses (stored under .wrangler/). Each file runs once: applied files are
// recorded in a _migrations table. Local only. For a deployed database use
// your host's tools, or "wrangler d1 migrations apply BRAIN_DB --remote".

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { getPlatformProxy } from "wrangler";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "migrations");

// SQL comments are removed first, so a semicolon inside one can't split a statement.
function statements(sql) {
  return sql
    .split("\n")
    .map((line) => line.replace(/--.*$/, ""))
    .join("\n")
    .split(";")
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

const proxy = await getPlatformProxy({ configPath: join(root, "wrangler.json") });
try {
  const db = proxy.env.BRAIN_DB;
  if (!db) throw new Error("wrangler.json has no D1 binding named BRAIN_DB");
  await db.prepare("CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)").run();
  const done = new Set((await db.prepare("SELECT name FROM _migrations").all()).results.map((r) => r.name));
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    if (done.has(file)) {
      console.log(`skip   ${file} (already applied)`);
      continue;
    }
    const batch = statements(readFileSync(join(dir, file), "utf8")).map((s) => db.prepare(s));
    batch.push(db.prepare("INSERT INTO _migrations (name, applied_at) VALUES (?, ?)").bind(file, new Date().toISOString()));
    await db.batch(batch);
    console.log(`apply  ${file} (${batch.length - 1} statements)`);
  }
} finally {
  await proxy.dispose();
}
