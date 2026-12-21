// Signing and checking requests from the runner. Web Crypto only, so the same
// code runs in Node, in a Worker and in the tests.
//
//   canonical = METHOD \n path-with-query \n timestamp \n nonce \n sha256(body)
//   signature = hex(HMAC-SHA256(secret, canonical))
//
// The method and path are part of what is signed, so a signature made for one
// route can't be used on another. The path is the route inside the app
// (/api/ingest), without the folder the app is mounted under. The brain repo
// signs the same way in scripts/lib/sign.mjs, and both repos test against one
// shared worked example.

export const HEADER_TIMESTAMP = "X-Runner-Timestamp";
export const HEADER_NONCE = "X-Runner-Nonce";
export const HEADER_SIGNATURE = "X-Runner-Signature";

/** How far a request's timestamp may be from the server's clock. */
export const MAX_SKEW_MS = 3 * 60 * 1000;
export const MIN_SECRET_LENGTH = 16;

/** The values in .env.example start with this. They must never be accepted. */
export function isPlaceholder(secret: string | undefined): boolean {
  return !secret || /^replace-me/i.test(secret);
}

function hex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function importKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

function hexToBytes(value: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[0-9a-f]{64}$/i.test(value)) return null;
  const bytes = new Uint8Array(new ArrayBuffer(32));
  for (let i = 0; i < 32; i++) bytes[i] = parseInt(value.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

export interface SignedParts {
  method: string;
  /** Route path plus query string, for example "/api/actions?status=queued" */
  path: string;
  timestamp: string;
  nonce: string;
  body: string;
}

export async function canonicalString(parts: SignedParts): Promise<string> {
  const bodyHash = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(parts.body)));
  return [parts.method.toUpperCase(), parts.path, parts.timestamp, parts.nonce, bodyHash].join("\n");
}

export async function signRequest(secret: string, parts: SignedParts): Promise<string> {
  const key = await importKey(secret);
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(await canonicalString(parts))));
}

export type VerifyResult =
  | { ok: true; nonce: string }
  | { ok: false; reason: "not_configured" | "missing_headers" | "stale_timestamp" | "bad_signature" };

/**
 * Checks the three headers against the method, path and body. The caller
 * still has to check the nonce against its store, so that a captured request
 * can't be replayed inside the time window.
 */
export async function verifySignedRequest(
  request: { method: string; path: string; headers: Headers; body: string },
  secret: string | undefined,
  options: { now?: number; development?: boolean } = {}
): Promise<VerifyResult> {
  // A missing, short or placeholder secret must never verify anything. The
  // placeholder is tolerated in development only, so the local demo works.
  if (!secret || secret.length < MIN_SECRET_LENGTH) return { ok: false, reason: "not_configured" };
  if (isPlaceholder(secret) && !options.development) return { ok: false, reason: "not_configured" };

  const timestamp = request.headers.get(HEADER_TIMESTAMP);
  const nonce = request.headers.get(HEADER_NONCE);
  const signature = request.headers.get(HEADER_SIGNATURE);
  if (!timestamp || !nonce || !signature) return { ok: false, reason: "missing_headers" };
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(nonce)) return { ok: false, reason: "missing_headers" };

  const now = options.now ?? Date.now();
  if (!/^\d{10,16}$/.test(timestamp) || Math.abs(now - Number(timestamp)) > MAX_SKEW_MS) {
    return { ok: false, reason: "stale_timestamp" };
  }

  const signatureBytes = hexToBytes(signature);
  if (!signatureBytes) return { ok: false, reason: "bad_signature" };

  const key = await importKey(secret);
  const message = new TextEncoder().encode(
    await canonicalString({ method: request.method, path: request.path, timestamp, nonce, body: request.body })
  );
  // subtle.verify compares in constant time.
  const valid = await crypto.subtle.verify("HMAC", key, signatureBytes, message);
  return valid ? { ok: true, nonce } : { ok: false, reason: "bad_signature" };
}
