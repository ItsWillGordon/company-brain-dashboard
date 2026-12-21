// Sign-in page. Public. If there is already a session, go to the overview.

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { sanitizeCallbackUrl } from "@/lib/guards";
import { SignInButton } from "./SignInButton";

export const metadata = { title: "Sign in" };

export default async function SignInPage({
  searchParams,
}: {
  searchParams?: Promise<{ callbackUrl?: string }>;
}) {
  // redirect() adds the base path itself.
  if (await getSession(await headers())) redirect("/");

  // The return address comes from the query string, so it is checked first.
  const callbackURL = sanitizeCallbackUrl((await searchParams)?.callbackUrl);

  return (
    <main className="main">
      <div className="center">
        <div className="card signin">
          <h1>Company Brain</h1>
          <p className="muted">Sign in with a Google account on the team&apos;s list.</p>
          <SignInButton callbackURL={callbackURL} />
        </div>
      </div>
    </main>
  );
}
