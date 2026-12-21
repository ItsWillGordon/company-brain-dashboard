// The bundled sample graph, built from the demo notes in the company-brain
// repo. It is what the graph view shows until a graph has been ingested.

import raw from "../../data/graph.sample.json";
import { parseGraphDoc } from "./graph.ts";
import type { GraphDoc } from "./types.ts";

const parsed = parseGraphDoc(raw);

export const sampleGraph: GraphDoc = parsed.ok
  ? parsed.graph
  : { nodes: [], edges: [], meta: { counts: { nodes: 0, edges: 0, byType: {}, byEdgeKind: {} } } };
