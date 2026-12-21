import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canonicalString,
  HEADER_NONCE,
  HEADER_SIGNATURE,
  HEADER_TIMESTAMP,
  isPlaceholder,
  MAX_SKEW_MS,
  signRequest,
  verifySignedRequest,
} from "../src/lib/hmac.ts";

// The same worked example is in the brain repo's tests
// (tests/dashboard-link.test.mjs). If either side changes how it signs, one
// of the two tests fails.
const VECTOR = {
  secret: "shared-test-vector-secret-0001",
  method: "POST",
  path: "/api/ingest",
  timestamp: "1800000000000",
  nonce: "vector-nonce-0001",
  body: '{"kind":"prune"}',
  canonical: "POST\n/api/ingest\n1800000000000\nvector-nonce-0001\na50a2e3af097c6e27d01312a6bf21af7cb6da619d452c413e32926e0e229a175",
  signature: "81e3e5632190fad8955411e2988cf973769b6be3f9ababd25d64b65d825a7ff9",
};
const NOW = Number(VECTOR.timestamp);

type Parts = { secret: string; method: string; path: string; timestamp: string; nonce: string; body: string };

async function request(over: Partial<Parts> = {}) {
  const p = { ...VECTOR, ...over };
  const signature = await signRequest(p.secret, p);
  return {
    method: p.method,
    path: p.path,
    body: p.body,
    headers: new Headers({ [HEADER_TIMESTAMP]: p.timestamp, [HEADER_NONCE]: p.nonce, [HEADER_SIGNATURE]: signature }),
  };
}

test("the signature matches the worked example shared with the brain repo", async () => {
  assert.equal(await canonicalString(VECTOR), VECTOR.canonical);
  assert.equal(await signRequest(VECTOR.secret, VECTOR), VECTOR.signature);
  const headers = new Headers({
    [HEADER_TIMESTAMP]: VECTOR.timestamp,
    [HEADER_NONCE]: VECTOR.nonce,
    [HEADER_SIGNATURE]: VECTOR.signature,
  });
  assert.deepEqual(
    await verifySignedRequest({ method: "POST", path: "/api/ingest", headers, body: VECTOR.body }, VECTOR.secret, { now: NOW }),
    { ok: true, nonce: VECTOR.nonce }
  );
});

test("the method, the path and the query are part of what is signed", async () => {
  const bad = { ok: false, reason: "bad_signature" };
  const signed = await request();
  assert.deepEqual(await verifySignedRequest({ ...signed, method: "GET" }, VECTOR.secret, { now: NOW }), bad);
  assert.deepEqual(await verifySignedRequest({ ...signed, path: "/api/actions" }, VECTOR.secret, { now: NOW }), bad);
  assert.deepEqual(await verifySignedRequest({ ...signed, path: "/api/ingest?x=1" }, VECTOR.secret, { now: NOW }), bad);
  const withQuery = await request({ method: "GET", path: "/api/actions?status=queued", body: "" });
  assert.equal((await verifySignedRequest(withQuery, VECTOR.secret, { now: NOW })).ok, true);
  assert.deepEqual(await verifySignedRequest({ ...withQuery, path: "/api/actions?status=all" }, VECTOR.secret, { now: NOW }), bad);
});

test("a changed body, nonce, timestamp or secret fails", async () => {
  const bad = { ok: false, reason: "bad_signature" };
  const signed = await request();
  assert.deepEqual(await verifySignedRequest({ ...signed, body: VECTOR.body + " " }, VECTOR.secret, { now: NOW }), bad);
  assert.deepEqual(await verifySignedRequest(await request({ secret: VECTOR.secret + "y" }), VECTOR.secret, { now: NOW }), bad);

  const otherNonce = new Headers(signed.headers);
  otherNonce.set(HEADER_NONCE, "vector-nonce-0002");
  assert.deepEqual(await verifySignedRequest({ ...signed, headers: otherNonce }, VECTOR.secret, { now: NOW }), bad);

  const otherTime = new Headers(signed.headers);
  otherTime.set(HEADER_TIMESTAMP, String(NOW + 1000));
  assert.deepEqual(await verifySignedRequest({ ...signed, headers: otherTime }, VECTOR.secret, { now: NOW }), bad);
});

test("old and future timestamps are refused, inside the window is fine", async () => {
  const stale = { ok: false, reason: "stale_timestamp" };
  const at = (ms: number) => request({ timestamp: String(ms) });
  assert.deepEqual(await verifySignedRequest(await at(NOW - MAX_SKEW_MS - 1), VECTOR.secret, { now: NOW }), stale);
  assert.deepEqual(await verifySignedRequest(await at(NOW + MAX_SKEW_MS + 1), VECTOR.secret, { now: NOW }), stale);
  assert.deepEqual(await verifySignedRequest(await request({ timestamp: "yesterday" }), VECTOR.secret, { now: NOW }), stale);
  assert.equal((await verifySignedRequest(await at(NOW - MAX_SKEW_MS + 1000), VECTOR.secret, { now: NOW })).ok, true);
});

test("missing or malformed headers are refused", async () => {
  const missing = { ok: false, reason: "missing_headers" };
  const signed = await request();
  assert.deepEqual(await verifySignedRequest({ ...signed, headers: new Headers() }, VECTOR.secret, { now: NOW }), missing);
  for (const name of [HEADER_TIMESTAMP, HEADER_NONCE, HEADER_SIGNATURE]) {
    const headers = new Headers(signed.headers);
    headers.delete(name);
    assert.deepEqual(await verifySignedRequest({ ...signed, headers }, VECTOR.secret, { now: NOW }), missing, name);
  }
  assert.deepEqual(await verifySignedRequest(await request({ nonce: "short" }), VECTOR.secret, { now: NOW }), missing);
  assert.deepEqual(await verifySignedRequest(await request({ nonce: "has spaces in it" }), VECTOR.secret, { now: NOW }), missing);
  for (const value of ["zz", "g".repeat(64), "ab".repeat(31), ""]) {
    const headers = new Headers(signed.headers);
    headers.set(HEADER_SIGNATURE, value);
    assert.equal((await verifySignedRequest({ ...signed, headers }, VECTOR.secret, { now: NOW })).ok, false, value);
  }
});

test("with no secret, a short one or the example value, nothing verifies", async () => {
  const none = { ok: false, reason: "not_configured" };
  assert.deepEqual(await verifySignedRequest(await request(), "", { now: NOW }), none);
  assert.deepEqual(await verifySignedRequest(await request(), undefined, { now: NOW }), none);
  assert.deepEqual(await verifySignedRequest(await request({ secret: "tiny" }), "tiny", { now: NOW }), none);

  // The value in .env.example is correctly signed here, and still refused.
  const example = "replace-me-replace-me-replace-me";
  assert.equal(isPlaceholder(example), true);
  assert.equal(isPlaceholder(VECTOR.secret), false);
  assert.deepEqual(await verifySignedRequest(await request({ secret: example }), example, { now: NOW }), none);
  // In development only, so the local demo works.
  assert.equal((await verifySignedRequest(await request({ secret: example }), example, { now: NOW, development: true })).ok, true);
});
