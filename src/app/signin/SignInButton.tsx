"use client";

// Starts Google sign-in. The server answers with the address to go to and
// the auth client sends the browser there.

import { useState } from "react";
import { createAuthClient } from "better-auth/react";
import { BASE_PATH } from "@/lib/guards";

const authClient = createAuthClient({ basePath: `${BASE_PATH}/api/auth` });

export function SignInButton({ callbackURL }: { callbackURL: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setError(null);
    setPending(true);
    try {
      const result = await authClient.signIn.social({ provider: "google", callbackURL });
      if (result?.error) throw new Error(result.error.message ?? "Sign-in is not available");
    } catch {
      setError("Sign-in could not start. Check that Google sign-in is configured.");
      setPending(false);
    }
  }

  return (
    <>
      <button type="button" className="btn primary" onClick={start} disabled={pending}>
        {pending ? "Redirecting" : "Continue with Google"}
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
