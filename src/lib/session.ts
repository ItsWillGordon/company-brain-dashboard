// The page-level session check. Server only.
//
// middleware.ts is the first gate. Every page calls this as well, so that a
// path the middleware fails to match still can't be read without a session.

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "./auth.ts";
import type { AppSession } from "./types.ts";

export async function requirePageSession(): Promise<AppSession> {
  const session = await getSession(await headers());
  // redirect() adds the base path itself.
  if (!session) redirect("/signin");
  return session;
}
