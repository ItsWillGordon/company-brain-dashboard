"use client";

// sigma.js draws with WebGL and needs a browser, so the graph component is
// loaded on the client only. Next allows ssr:false only inside a client
// component, which is why this thin wrapper exists.

import dynamic from "next/dynamic";
import type { LayoutMode } from "@/lib/graph";
import type { GraphDoc } from "@/lib/types";

const BrainGraph = dynamic(() => import("@/components/BrainGraph"), {
  ssr: false,
  loading: () => <div className="graph graph-loading muted">Loading the graph</div>,
});

export default function BrainGraphClient(props: {
  graph: GraphDoc;
  source: "ingested" | "sample";
  initialNodeId: string | null;
  initialLayout: LayoutMode;
}) {
  return <BrainGraph {...props} />;
}
