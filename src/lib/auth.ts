// Sign-in. Server only: never import this from a client component.
//
// Two modes:
//   - Google sign-in through Better Auth. A user gets in only when Google has
//     verified the address and the address is in ALLOWED_EMAILS.
//   - Local demo mode (DEMO_MODE=1, ignored in production builds). No
//     sign-in, one fixed fictional user. See guards.ts.
//
// The Google path builds and type-checks. It has not been run against a live
// Google OAuth client, so treat the first deployment as a test of it.

import { betterAuth } from "better-auth";
import { BASE_PATH, DEMO_USER, demoModeEnabled, isAllowedUser, parseAllowedEmails } from "./guards.ts";
import type { AppSession } from "./types.ts";

const env = process.env as Record<string, string | undefined>;

function allowedEmails(): Set<string> {
  return parseAllowedEmails(env["ALLOWED_EMAILS"]);
}

const googleConfigured = Boolean(env["GOOGLE_CLIENT_ID"] && env["GOOGLE_CLIENT_SECRET"]);

const publicOrigin = (env["BETTER_AUTH_BASE_URL"] ?? "http://localhost:3000").replace(/\/+$/, "");

export const auth = betterAuth({
  secret: env["BETTER_AUTH_SECRET"],
  baseURL: publicOrigin,
  // Next removes the base path before a route handler sees the request, so
  // the router is mounted at /api/auth here even though browsers call
  // /app/api/auth.
  basePath: "/api/auth",
  session: {
    expiresIn: 7 * 24 * 60 * 60,
    cookieCache: { enabled: true, maxAge: 5 * 60 },
  },
  socialProviders: googleConfigured
    ? {
        google: {
          clientId: env["GOOGLE_CLIENT_ID"] ?? "",
          clientSecret: env["GOOGLE_CLIENT_SECRET"] ?? "",
          // Google sends the browser back here, so this one needs the base
          // path written out. Without it the callback would arrive outside the app.
          redirectURI: `${publicOrigin}${BASE_PATH}/api/auth/callback/google`,
          // Limits the Google account chooser to one Workspace domain. A hint
          // to Google only: the allowlist below is what decides.
          ...(env["GOOGLE_WORKSPACE_DOMAIN"] ? { hd: env["GOOGLE_WORKSPACE_DOMAIN"] } : {}),
        },
      }
    : {},
  databaseHooks: {
    user: {
      create: {
        // Refuse to create a user who isn't verified and on the list.
        before: async (user) => (isAllowedUser(user, allowedEmails()) ? { data: user } : false),
      },
    },
  },
});

/**
 * The current session, or null. The allowlist is checked again on every
 * request, so removing an address from ALLOWED_EMAILS locks that person out
 * even while their cookie is still valid.
 */
export async function getSession(headers: Headers): Promise<AppSession | null> {
  if (demoModeEnabled(env)) return { user: { ...DEMO_USER }, demo: true };

  let session: Awaited<ReturnType<typeof auth.api.getSession>> = null;
  try {
    session = await auth.api.getSession({ headers });
  } catch {
    return null;
  }
  if (!session || !isAllowedUser(session.user, allowedEmails())) return null;
  return {
    user: {
      email: session.user.email.toLowerCase(),
      name: session.user.name ?? null,
      image: session.user.image ?? null,
    },
    demo: false,
  };
}
