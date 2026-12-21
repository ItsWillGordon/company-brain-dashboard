// Small helpers shared by the API routes.

import { NextResponse } from "next/server";
import { claimNonce, getBindings } from "./db.ts";
import type { Bindings } from "./db.ts";
import { normalizePath } from "./guards.ts";
import { verifySignedRequest } from "./hmac.ts";
import { MAX_BODY_BYTES, readLimited } from "./ingest.ts";

export function fail(status: number, error: string, code?: string): NextResponse {
  return NextResponse.json({ ok: false, error, code }, { status, headers: { "Cache-Control": "no-store" } });
}

/** Reads the body as text. Stops reading, and refuses, once it passes the size limit. */
export async function readBody(req: Request): Promise<string | NextResponse> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return fail(413, "Request body too large");
  const body = await readLimited(req.body, MAX_BODY_BYTES);
  return body === null ? fail(413, "Request body too large") : body;
}

/**
 * Authenticates a request from the runner: signature over method, path and
 * body, then the time window, then the nonce. Returns the bindings, or the
 * error response to send back.
 */
export async function authenticateRunner(req: Request, rawBody: string): Promise<Bindings | NextResponse> {
  const url = new URL(req.url);
  const verified = await verifySignedRequest(
    { method: req.method, path: normalizePath(url.pathname) + url.search, headers: req.headers, body: rawBody },
    process.env["INGEST_SECRET"],
    { development: process.env.NODE_ENV === "development" }
  );
  if (!verified.ok) {
    if (verified.reason === "not_configured") return fail(503, "Runner secret is not configured");
    if (verified.reason === "stale_timestamp") return fail(400, "Timestamp outside the allowed window", "STALE_TIMESTAMP");
    return fail(401, "Signature check failed", "BAD_SIGNATURE");
  }
  const bindings = getBindings();
  if (!bindings) return fail(503, "Database is not bound");
  if (!(await claimNonce(bindings.db, verified.nonce))) return fail(409, "Nonce already used", "NONCE_REPLAY");
  return bindings;
}
