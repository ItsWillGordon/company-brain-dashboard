// Root layout: the sidebar and the page. Access is decided in middleware.ts.
// This only shows who is signed in.

import type { Metadata } from "next";
import type { ReactNode } from "react";
import { headers } from "next/headers";
import { Nav } from "@/components/Nav";
import { getSession } from "@/lib/auth";
import "./globals.css";

export const metadata: Metadata = {
  title: "Company Brain",
  description: "Dashboard for a team's shared Claude Code repo",
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const session = await getSession(await headers());
  return (
    <html lang="en">
      <body>
        <div className="shell">
          <Nav session={session} />
          {children}
        </div>
      </body>
    </html>
  );
}
