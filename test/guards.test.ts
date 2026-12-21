import assert from "node:assert/strict";
import { test } from "node:test";
import {
  configProblems,
  demoModeEnabled,
  isAllowedUser,
  isApiPath,
  isPublicPath,
  normalizePath,
  parseAllowedEmails,
  safeHttpsUrl,
  sameOrigin,
  sanitizeCallbackUrl,
  securityHeaders,
} from "../src/lib/guards.ts";

test("the base path is stripped whether or not the framework already did it", () => {
  assert.equal(normalizePath("/app"), "/");
  assert.equal(normalizePath("/app/graph"), "/graph");
  assert.equal(normalizePath("/graph"), "/graph");
  assert.equal(normalizePath("/app/graph/"), "/graph");
  assert.equal(normalizePath("/application"), "/application");
});

test("only the listed paths are public", () => {
  for (const path of ["/signin", "/app/signin", "/api/health", "/app/api/health", "/api/ingest", "/api/actions", "/api/auth/callback/google", "/app/api/auth/sign-in/social"]) {
    assert.equal(isPublicPath(path), true, path);
  }
  for (const path of ["/", "/app", "/graph", "/app/graph", "/approvals", "/night-log", "/api/graph", "/api/approvals", "/api/healthz", "/api/health/extra", "/api/ingest/anything", "/api/authx", "/signin/other", "/api", "/_next/data/x.json"]) {
    assert.equal(isPublicPath(path), false, path);
  }
  assert.equal(isApiPath("/app/api/graph"), true);
  assert.equal(isApiPath("/app/graph"), false);
});

test("the allowlist: verified, listed, and never open by default", () => {
  const allowed = parseAllowedEmails(" Dana@Northfield.example , theo@northfield.example,,not-an-address ");
  assert.deepEqual([...allowed], ["dana@northfield.example", "theo@northfield.example"]);
  assert.equal(isAllowedUser({ email: "DANA@northfield.example", emailVerified: true }, allowed), true);
  assert.equal(isAllowedUser({ email: "dana@northfield.example", emailVerified: false }, allowed), false);
  assert.equal(isAllowedUser({ email: "dana@northfield.example" }, allowed), false);
  assert.equal(isAllowedUser({ email: "someone@elsewhere.example", emailVerified: true }, allowed), false);
  assert.equal(isAllowedUser(null, allowed), false);
  assert.equal(isAllowedUser({ email: "dana@northfield.example", emailVerified: true }, parseAllowedEmails(undefined)), false);
  assert.equal(isAllowedUser({ email: "", emailVerified: true }, parseAllowedEmails("")), false);
});

test("demo mode needs the flag and a build that is not a production build", () => {
  assert.equal(demoModeEnabled({ DEMO_MODE: "1", NODE_ENV: "development" }), true);
  assert.equal(demoModeEnabled({ DEMO_MODE: "1", NODE_ENV: "production" }), false);
  assert.equal(demoModeEnabled({ NODE_ENV: "development" }), false);
  assert.equal(demoModeEnabled({ DEMO_MODE: "true", NODE_ENV: "development" }), false);
  // Nothing in a request can switch it on: the function takes the environment only.
  assert.equal(demoModeEnabled.length, 1);
});

test("outside development, missing or example secrets stop the app from serving", () => {
  const good = { NODE_ENV: "production", BETTER_AUTH_SECRET: "k".repeat(40), INGEST_SECRET: "j".repeat(24) };
  assert.deepEqual(configProblems(good), []);
  assert.deepEqual(configProblems({ NODE_ENV: "production" }), ["BETTER_AUTH_SECRET", "INGEST_SECRET"]);
  assert.deepEqual(configProblems({ ...good, INGEST_SECRET: "replace-me-replace-me-replace-me" }), ["INGEST_SECRET"]);
  assert.deepEqual(configProblems({ ...good, BETTER_AUTH_SECRET: "replace-me-replace-me-replace-me-replace-me" }), ["BETTER_AUTH_SECRET"]);
  assert.deepEqual(configProblems({ ...good, BETTER_AUTH_SECRET: "too-short" }), ["BETTER_AUTH_SECRET"]);
  assert.deepEqual(configProblems({ ...good, NODE_ENV: undefined }), [], "an unset NODE_ENV is not development");
  assert.deepEqual(configProblems({ NODE_ENV: undefined }), ["BETTER_AUTH_SECRET", "INGEST_SECRET"]);
  // The local demo runs on the example file.
  assert.deepEqual(configProblems({ NODE_ENV: "development", INGEST_SECRET: "replace-me-replace-me-replace-me" }), []);
});

test("the return address after sign-in can only be a page of this app", () => {
  assert.equal(sanitizeCallbackUrl("/app/graph?node=notes/a"), "/app/graph?node=notes/a");
  assert.equal(sanitizeCallbackUrl("/app"), "/app");
  for (const bad of ["https://evil.example/app", "//evil.example/app", "/\\evil.example", "/app//evil.example", "/elsewhere", "/application", "app/graph", "/app/\u0009x", "", null, undefined]) {
    assert.equal(sanitizeCallbackUrl(bad), "/app", String(bad));
  }
});

test("only https links are kept", () => {
  assert.equal(safeHttpsUrl("https://git.example.com/pull/7"), "https://git.example.com/pull/7");
  for (const bad of ["javascript:alert(1)", "JAVASCRIPT:alert(1)", "data:text/html,x", "http://plain.example", "/relative", "", 7, null, "https://" + "a".repeat(3000)]) {
    assert.equal(safeHttpsUrl(bad), null, String(bad).slice(0, 30));
  }
});

test("security headers: a nonce for scripts, no inline styles, and loosened in development only", () => {
  const prod = securityHeaders("abc123");
  const csp = prod["Content-Security-Policy"] ?? "";
  assert.match(csp, /script-src 'self' 'nonce-abc123' 'strict-dynamic'(;|$)/);
  assert.match(csp, /style-src 'self'(;|$)/);
  assert.match(csp, /img-src 'self' data:(;|$)/);
  assert.ok(!csp.includes("unsafe-eval") && !csp.includes("unsafe-inline") && !csp.includes("https:"));
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /object-src 'none'/);
  assert.equal(prod["X-Frame-Options"], "DENY");
  assert.equal(prod["X-Content-Type-Options"], "nosniff");
  assert.equal(prod["Strict-Transport-Security"], "max-age=31536000");
  const dev = securityHeaders("abc123", true)["Content-Security-Policy"] ?? "";
  assert.match(dev, /'unsafe-eval'/);
  assert.match(dev, /style-src 'self' 'unsafe-inline'/);
});

test("a state-changing request must name this site in its Origin header", () => {
  assert.equal(sameOrigin("http://127.0.0.1:3000", "127.0.0.1:3000"), true);
  assert.equal(sameOrigin("https://brain.example.com", "internal:8080", "brain.example.com"), true);
  assert.equal(sameOrigin(null, "127.0.0.1:3000"), false, "no Origin, no pass");
  assert.equal(sameOrigin("", "127.0.0.1:3000"), false);
  assert.equal(sameOrigin("https://evil.example", "127.0.0.1:3000"), false);
  assert.equal(sameOrigin("http://127.0.0.1:4000", "127.0.0.1:3000"), false);
  assert.equal(sameOrigin("not a url", "127.0.0.1:3000"), false);
  assert.equal(sameOrigin("https://evil.example", null), false);
});
