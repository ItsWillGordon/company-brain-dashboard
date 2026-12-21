// GET /api/graph. Needs a session. Returns the latest ingested graph, or the
// bundled sample when nothing has been ingested yet.

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { getBindings, getStoredGraph } from "@/lib/db";
import { graphFingerprint } from "@/lib/graph";
import { fail } from "@/lib/http";
import { sampleGraph } from "@/lib/sample-graph";

export async function GET(req: NextRequest): Promise<NextResponse> {
  // The middleware already checked. Checking again here means a mistake in
  // the matcher can't expose the graph.
  if (!(await getSession(req.headers))) return fail(401, "Unauthorized");

  const bindings = getBindings();
  const stored = bindings ? await getStoredGraph(bindings.kv).catch(() => null) : null;
  const graph = stored ?? sampleGraph;

  const etag = `"${graphFingerprint(graph)}"`;
  const headers = { "Cache-Control": "private, max-age=60, must-revalidate", ETag: etag };
  if (req.headers.get("If-None-Match") === etag) return new NextResponse(null, { status: 304, headers });
  return NextResponse.json({ ok: true, source: stored ? "ingested" : "sample", data: graph }, { headers });
}
