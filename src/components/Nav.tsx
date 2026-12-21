"use client";

// The sidebar. next/link adds the base path itself, so hrefs here are written
// without it. Writing "/app/graph" would render as "/app/app/graph".

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createAuthClient } from "better-auth/react";
import { BASE_PATH } from "@/lib/guards";
import type { AppSession } from "@/lib/types";

const ITEMS = [
  { href: "/", label: "Overview" },
  { href: "/graph", label: "Graph" },
  { href: "/approvals", label: "Approvals" },
  { href: "/night-log", label: "Night log" },
] as const;

// The auth client needs the full mount path. A relative baseURL makes it throw.
const authClient = createAuthClient({ basePath: `${BASE_PATH}/api/auth` });

export function Nav({ session }: { session: AppSession | null }) {
  const pathname = usePathname();

  async function signOut() {
    await authClient.signOut();
    window.location.assign(`${BASE_PATH}/signin`);
  }

  return (
    <nav className="sidebar" aria-label="Main">
      <div className="sidebar-title">
        Company Brain
        <small>Northfield Studio (demo)</small>
      </div>
      <ul>
        {ITEMS.map((item) => {
          const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          return (
            <li key={item.href}>
              <Link href={item.href} aria-current={active ? "page" : undefined}>
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="sidebar-foot">
        {session ? (
          <>
            <div>{session.user.name ?? session.user.email}</div>
            {session.demo ? (
              <div>Demo mode, no sign-in</div>
            ) : (
              <button type="button" onClick={signOut}>
                Sign out
              </button>
            )}
          </>
        ) : (
          <Link href="/signin">Sign in</Link>
        )}
      </div>
    </nav>
  );
}
