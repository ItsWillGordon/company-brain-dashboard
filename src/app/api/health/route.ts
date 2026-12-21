// GET /api/health. Public. Says the app is up and nothing else: no database
// read, no configuration, nothing an outsider could learn from.

import { NextResponse } from "next/server";

export function GET(): NextResponse {
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
