// Better Auth's own routes: sign-in, the Google callback, sign-out, session.
// Public in the middleware, because nobody has a session before signing in.
// Who is let in is decided in src/lib/auth.ts.

import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth";

export const { GET, POST } = toNextJsHandler(auth);
