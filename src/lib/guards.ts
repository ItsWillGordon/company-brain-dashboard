// The access rules, as plain functions with no framework imports, so the
// tests can call them directly. middleware.ts and auth.ts apply them.

/** Where the app is mounted. Also set in next.config.mjs. */
export const BASE_PATH = "/app";

// ─── Which paths need a session ───────────────────────────────────────────────
// Deny by default: a path needs a session unless it is listed here.

const PUBLIC_PATHS: readonly RegExp[] = [
  /^\/api\/auth(\/|$)/, // sign-in, callback, sign-out
  /^\/api\/health$/, // liveness check, returns no data
  /^\/api\/ingest$/, // signed by the runner, checked in the route
  /^\/api\/actions$/, // signed by the runner, checked in the route
  /^\/signin$/, // the sign-in page itself
];

/**
 * Next strips the base path from the pathname in some places and not in
 * others, depending on version. Strip it here so the checks see one form.
 */
export function normalizePath(pathname: string): string {
  if (pathname === BASE_PATH) return "/";
  const stripped = pathname.startsWith(`${BASE_PATH}/`) ? pathname.slice(BASE_PATH.length) : pathname;
  return stripped.length > 1 ? stripped.replace(/\/+$/, "") : stripped;
}

export function isPublicPath(pathname: string): boolean {
  const path = normalizePath(pathname);
  return PUBLIC_PATHS.some((re) => re.test(path));
}

export function isApiPath(pathname: string): boolean {
  return normalizePath(pathname).startsWith("/api/");
}

// ─── Who may sign in ──────────────────────────────────────────────────────────

export function parseAllowedEmails(raw: string | undefined): Set<string> {
  return new Set(
    (raw ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.includes("@"))
  );
}

/**
 * A user is let in only when the identity provider has verified the address
 * and the address is on the list. An empty list lets nobody in.
 */
export function isAllowedUser(
  user: { email?: string | null; emailVerified?: boolean | null } | null | undefined,
  allowed: ReadonlySet<string>
): boolean {
  if (!user || typeof user.email !== "string") return false;
  if (user.emailVerified !== true) return false;
  return allowed.has(user.email.trim().toLowerCase());
}

// ─── Local demo mode ──────────────────────────────────────────────────────────

export const DEMO_USER = {
  email: "demo@northfield.example",
  name: "Demo User",
  image: null,
} as const;

/**
 * Demo mode skips sign-in and uses DEMO_USER. It needs DEMO_MODE=1 and a
 * build that is not a production build. Nothing in the request can switch it
 * on, and setting the variable on a deployed copy does nothing.
 */
export function demoModeEnabled(env: Record<string, string | undefined>): boolean {
  return env["DEMO_MODE"] === "1" && env["NODE_ENV"] !== "production";
}

// ─── Configuration that must be right before anything is served ───────────────

/**
 * Outside development the app refuses to serve until its two secrets are set
 * to something other than the placeholders in .env.example. Returns what is
 * wrong, by variable name only.
 */
export function configProblems(env: Record<string, string | undefined>): string[] {
  if (env["NODE_ENV"] === "development") return [];
  const problems: string[] = [];
  const check = (name: string, min: number) => {
    const value = env[name] ?? "";
    if (value.length < min || /^replace-me/i.test(value)) problems.push(name);
  };
  check("BETTER_AUTH_SECRET", 32);
  check("INGEST_SECRET", 16);
  return problems;
}

// ─── Requests that change state ───────────────────────────────────────────────

/**
 * A request that changes state must carry an Origin header naming this site,
 * as seen in the Host header or in the header a proxy in front of the app
 * sets. Browsers send Origin on every POST, so a request without one is
 * refused too.
 */
export function sameOrigin(
  origin: string | null | undefined,
  host: string | null | undefined,
  forwardedHost?: string | null
): boolean {
  if (!origin) return false;
  let originHost: string;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }
  return [host, forwardedHost].some((h) => typeof h === "string" && h.toLowerCase() === originHost);
}

// ─── Redirect targets and links ───────────────────────────────────────────────

/**
 * The page to return to after sign-in comes from the query string, so it is
 * untrusted. Only a path on this site, under the base path, is accepted.
 */
export function sanitizeCallbackUrl(raw: string | null | undefined): string {
  if (
    typeof raw === "string" &&
    (raw === BASE_PATH || raw.startsWith(`${BASE_PATH}/`)) &&
    !raw.includes("//") &&
    !raw.includes("\\") &&
    !/[\u0000-\u001f]/.test(raw)
  ) {
    return raw;
  }
  return BASE_PATH;
}

/**
 * Links that arrive through the ingest endpoint are shown as clickable. Only
 * https links are kept, which rules out javascript: and data: addresses.
 */
export function safeHttpsUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2000) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

// ─── Response headers ─────────────────────────────────────────────────────────

/**
 * Next writes small inline scripts into every page, so a plain
 * "script-src 'self'" would stop the page from starting. Each response gets a
 * fresh nonce instead, and only scripts carrying it may run. In development
 * hot reload also needs eval, a websocket and injected style tags, so those
 * are allowed there only.
 */
export function securityHeaders(nonce: string, development = false): Record<string, string> {
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ""}`,
    development ? "style-src 'self' 'unsafe-inline'" : "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    development ? "connect-src 'self' ws:" : "connect-src 'self'",
    "worker-src 'self' blob:",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
  return {
    "Content-Security-Policy": csp,
    // This host only. Add includeSubDomains yourself once every subdomain is on https.
    "Strict-Transport-Security": "max-age=31536000",
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  };
}
