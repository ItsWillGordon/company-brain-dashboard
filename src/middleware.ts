// Runs on every request. Two jobs:
//   0. Refuse everything while a secret is missing or still a placeholder.
//   1. Deny by default: a path needs a session unless guards.ts lists it as public.
//   2. Security headers on every response, with a fresh script nonce.
//
// This file must stay in src/. With a src/ folder, Next ignores a
// middleware.ts at the repo root without any warning.

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { BASE_PATH, configProblems, isApiPath, isPublicPath, normalizePath, securityHeaders } from "@/lib/guards";

function withHeaders(response: NextResponse, headers: Record<string, string>): NextResponse {
  for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
  return response;
}

export async function middleware(request: NextRequest): Promise<NextResponse> {
  const nonce = btoa(crypto.randomUUID());
  const headers = securityHeaders(nonce, process.env.NODE_ENV === "development");
  const pathname = request.nextUrl.pathname;

  // With a secret missing or still set to the example value, serve nothing.
  const problems = configProblems(process.env as Record<string, string | undefined>);
  if (problems.length > 0) {
    return withHeaders(
      NextResponse.json({ ok: false, error: `Not configured: set ${problems.join(" and ")}` }, { status: 503 }),
      headers
    );
  }

  if (!isPublicPath(pathname)) {
    const session = await getSession(request.headers);
    if (!session) {
      if (isApiPath(pathname)) {
        return withHeaders(NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 }), headers);
      }
      // Send the browser to the sign-in page, and remember where it was going.
      const signIn = new URL(`${BASE_PATH}/signin`, request.url);
      const target = normalizePath(pathname);
      signIn.searchParams.set("callbackUrl", `${BASE_PATH}${target === "/" ? "" : target}${request.nextUrl.search}`);
      return withHeaders(NextResponse.redirect(signIn), headers);
    }
  }

  // Next reads the nonce from the request's CSP header and puts it on its own scripts.
  const forwarded = new Headers(request.headers);
  forwarded.set("x-nonce", nonce);
  forwarded.set("Content-Security-Policy", headers["Content-Security-Policy"] ?? "");
  return withHeaders(NextResponse.next({ request: { headers: forwarded } }), headers);
}

// Patterns here are relative to the base path. Next adds "/app" itself, so
// writing "/app/..." would match "/app/app/..." and the middleware would
// never run.
//
// The first entry is needed. The second pattern compiles to "/app/<something>",
// which does not match the bare "/app" that the overview page is served at.
// scripts/check-gate.mjs checks the compiled result after every build.
export const config = {
  matcher: ["/", "/((?!_next/static|_next/image|favicon.ico).*)"],
};
