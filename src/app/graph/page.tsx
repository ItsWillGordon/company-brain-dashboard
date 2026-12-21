// The graph view. The graph is read on the server and handed to the client
// component. It comes from KV once the runner has ingested one, and from the
// bundled sample until then.

import type { Metadata } from "next";
import BrainGraphClient from "@/components/BrainGraphClient";
import { getBindings, getStoredGraph } from "@/lib/db";
import { sampleGraph } from "@/lib/sample-graph";
import { requirePageSession } from "@/lib/session";

export const metadata: Metadata = { title: "Graph" };
export const dynamic = "force-dynamic";

export default async function GraphPage({
  searchParams,
}: {
  searchParams?: Promise<{ node?: string; layout?: string }>;
}) {
  await requirePageSession();
  const params = await searchParams;
  const bindings = getBindings();
  const stored = bindings ? await getStoredGraph(bindings.kv).catch(() => null) : null;

  return (
    <main className="main flush">
      <BrainGraphClient
        graph={stored ?? sampleGraph}
        source={stored ? "ingested" : "sample"}
        initialNodeId={params?.node ?? null}
        initialLayout={params?.layout === "org" ? "org" : "force"}
      />
    </main>
  );
}
