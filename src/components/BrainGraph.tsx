"use client";

// The knowledge-graph view: sigma.js on top of graphology, with positions
// computed ahead of time by the brain repo's graph builder.
//
// Search flies to a note. Clicking a note highlights what it is joined to and
// opens the drawer. The type chips filter. The layout button moves every note
// between the force layout and the org chart. The selected note and the
// layout are kept in the address, so a view can be shared as a link.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Graph from "graphology";
import Sigma from "sigma";
import {
  buildNodeMap,
  deptColor,
  FALLBACK_COLOR,
  getNeighborIds,
  getNodeEdges,
  NODE_COLORS,
  positionFor,
  searchNodes,
  uniqueDepts,
} from "@/lib/graph";
import type { LayoutMode } from "@/lib/graph";
import { NODE_TYPES } from "@/lib/types";
import type { GraphDoc, GraphNode } from "@/lib/types";
import GraphDrawer from "./GraphDrawer";

const EDGE = "#c5cad3";
const EDGE_STRONG = "#4b5563";
const EDGE_FAINT = "#eceef1";
const NODE_FAINT = "#dfe3e8";
const MOVE_MS = 600;

interface Props {
  graph: GraphDoc;
  source: "ingested" | "sample";
  initialNodeId: string | null;
  initialLayout: LayoutMode;
}

// sigma draws with WebGL. Without it (an old browser, or graphics turned
// off) the page says so and skips the canvas.
function hasWebGL(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

function toGraphology(doc: GraphDoc, mode: LayoutMode): Graph {
  const g = new Graph({ type: "directed", multi: false });
  for (const n of doc.nodes) {
    g.addNode(n.id, { ...positionFor(n, mode), size: n.size, label: n.label, color: NODE_COLORS[n.type] });
  }
  for (const e of doc.edges) {
    // Two notes can be joined by more than one kind of link. Draw one line.
    if (g.hasEdge(e.source, e.target)) continue;
    g.addEdge(e.source, e.target, { size: Math.max(0.6, e.weight * 0.7), color: EDGE });
  }
  return g;
}

export default function BrainGraph({ graph, source, initialNodeId, initialLayout }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sigmaRef = useRef<Sigma | null>(null);
  const graphRef = useRef<Graph | null>(null);

  const nodeMap = useMemo(() => buildNodeMap(graph.nodes), [graph.nodes]);
  const depts = useMemo(() => uniqueDepts(graph.nodes), [graph.nodes]);

  // An id from the address that isn't in the graph is ignored. Selecting it
  // would grey out every note with nothing to show for it.
  const [selectedId, setSelectedId] = useState<string | null>(
    initialNodeId && nodeMap.has(initialNodeId) ? initialNodeId : null
  );
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [hiddenTypes, setHiddenTypes] = useState<ReadonlySet<string>>(new Set());
  const [query, setQuery] = useState("");
  const [layout, setLayout] = useState<LayoutMode>(initialLayout);
  const [moving, setMoving] = useState(false);
  // This component only ever renders in a browser (see BrainGraphClient).
  const [supported] = useState(hasWebGL);

  const results = useMemo(() => searchNodes(query, graph.nodes).slice(0, 12), [query, graph.nodes]);
  const focusId = selectedId ?? hoveredId;
  const neighbours = useMemo(
    () => (focusId ? getNeighborIds(focusId, graph.edges) : new Set<string>()),
    [focusId, graph.edges]
  );
  const selectedNode = selectedId ? (nodeMap.get(selectedId) ?? null) : null;
  const selectedEdges = useMemo(
    () => (selectedId ? getNodeEdges(selectedId, graph.edges) : []),
    [selectedId, graph.edges]
  );

  // Build sigma once per graph.
  useEffect(() => {
    if (!containerRef.current || !supported) return;
    const g = toGraphology(graph, initialLayout);
    const sigma = new Sigma(g, containerRef.current, {
      renderEdgeLabels: false,
      labelRenderedSizeThreshold: 5,
      // Fewer labels where notes crowd together. The rest show on hover.
      labelDensity: 0.45,
      labelGridCellSize: 150,
      labelSize: 13,
      stagePadding: 70,
      labelColor: { color: "#111827" },
      defaultEdgeColor: EDGE,
      zIndex: true,
    });
    graphRef.current = g;
    sigmaRef.current = sigma;

    sigma.on("clickNode", ({ node }) => {
      setSelectedId((current) => (current === node ? null : node));
      setHoveredId(null);
    });
    sigma.on("clickStage", () => setSelectedId(null));
    sigma.on("enterNode", ({ node }) => setHoveredId(node));
    sigma.on("leaveNode", () => setHoveredId(null));

    return () => {
      sigma.kill();
      sigmaRef.current = null;
      graphRef.current = null;
    };
  }, [graph, initialLayout, supported]);

  // Colours, dimming and filters are applied by reducers each time state changes.
  useEffect(() => {
    const sigma = sigmaRef.current;
    const g = graphRef.current;
    if (!sigma || !g) return;

    const visible = (n: GraphNode | undefined) => n !== undefined && !hiddenTypes.has(n.type);
    const baseColor = (n: GraphNode) =>
      layout === "org" ? deptColor(n.dept, depts) : (NODE_COLORS[n.type] ?? FALLBACK_COLOR);

    sigma.setSetting("nodeReducer", (id, data) => {
      const n = nodeMap.get(id);
      if (!n || !visible(n)) return { ...data, hidden: true };
      if (!focusId) return { ...data, color: baseColor(n) };
      if (id !== focusId && !neighbours.has(id)) return { ...data, color: NODE_FAINT, label: "", zIndex: 0 };
      return {
        ...data,
        color: baseColor(n),
        forceLabel: true,
        zIndex: id === focusId ? 2 : 1,
        size: id === focusId ? data.size * 1.4 : data.size,
      };
    });
    sigma.setSetting("edgeReducer", (edge, data) => {
      const [src, tgt] = g.extremities(edge);
      if (!visible(nodeMap.get(src)) || !visible(nodeMap.get(tgt))) return { ...data, hidden: true };
      if (!focusId) return { ...data, color: EDGE };
      const touches = src === focusId || tgt === focusId;
      return { ...data, color: touches ? EDGE_STRONG : EDGE_FAINT, zIndex: touches ? 1 : 0 };
    });
    sigma.refresh();
  }, [focusId, neighbours, hiddenTypes, layout, nodeMap, depts]);

  // Keep the selection and the layout in the address.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (selectedId) url.searchParams.set("node", selectedId);
    else url.searchParams.delete("node");
    if (layout === "org") url.searchParams.set("layout", "org");
    else url.searchParams.delete("layout");
    window.history.replaceState(null, "", url.toString());
  }, [selectedId, layout]);

  const flyTo = useCallback((id: string) => {
    const sigma = sigmaRef.current;
    if (!sigma || !graphRef.current?.hasNode(id)) return;
    const at = sigma.getNodeDisplayData(id);
    if (at) void sigma.getCamera().animate({ x: at.x, y: at.y, ratio: 0.45 }, { duration: 500 });
    setSelectedId(id);
    setQuery("");
  }, []);

  const switchLayout = useCallback(() => {
    const sigma = sigmaRef.current;
    const g = graphRef.current;
    if (!sigma || !g || moving) return;
    const target: LayoutMode = layout === "force" ? "org" : "force";
    const from = new Map<string, { x: number; y: number }>();
    for (const id of g.nodes()) {
      from.set(id, { x: g.getNodeAttribute(id, "x") as number, y: g.getNodeAttribute(id, "y") as number });
    }
    const started = performance.now();
    setMoving(true);

    const step = (time: number) => {
      const t = Math.min((time - started) / MOVE_MS, 1);
      const eased = t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t);
      for (const n of graph.nodes) {
        const a = from.get(n.id);
        if (!a) continue;
        const b = positionFor(n, target);
        g.mergeNodeAttributes(n.id, { x: a.x + (b.x - a.x) * eased, y: a.y + (b.y - a.y) * eased });
      }
      if (t < 1) {
        requestAnimationFrame(step);
      } else {
        setLayout(target);
        setMoving(false);
        void sigma.getCamera().animatedReset({ duration: 300 });
      }
    };
    requestAnimationFrame(step);
  }, [graph.nodes, layout, moving]);

  const toggleType = (type: string) =>
    setHiddenTypes((current) => {
      const next = new Set(current);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });

  return (
    <div className="graph">
      <div ref={containerRef} className="graph-canvas" />
      {!supported && (
        <div className="empty graph-note">
          The graph is drawn with WebGL, which this browser has turned off or doesn&apos;t support.
        </div>
      )}

      <div className="graph-bar">
        <div className="row">
          <div className="graph-search">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search notes"
              aria-label="Search notes"
            />
            {results.length > 0 && (
              <ul className="graph-results">
                {results.map((id) => {
                  const n = nodeMap.get(id);
                  if (!n) return null;
                  return (
                    <li key={id}>
                      <button type="button" onClick={() => flyTo(id)}>
                        <span className={`dot t-${n.type}`} />
                        {n.label}
                        <span className="spacer" />
                        <span className="muted">{n.type}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <span className="spacer" />
          <button type="button" className="btn" onClick={switchLayout} disabled={moving}>
            {layout === "force" ? "Org chart" : "Force layout"}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => void sigmaRef.current?.getCamera().animatedReset({ duration: 300 })}
          >
            Fit
          </button>
        </div>
        <div className="row">
          {NODE_TYPES.map((type) => {
            const count = graph.meta.counts.byType[type] ?? 0;
            if (count === 0) return null;
            const on = !hiddenTypes.has(type);
            return (
              <button
                type="button"
                key={type}
                className={`chip${on ? "" : " off"}`}
                aria-pressed={on}
                onClick={() => toggleType(type)}
              >
                <span className={`dot t-${type}`} />
                {type} <small>{count}</small>
              </button>
            );
          })}
        </div>
      </div>

      <div className="graph-foot">
        {graph.meta.counts.nodes} notes, {graph.meta.counts.edges} links.{" "}
        {source === "sample" ? "Bundled sample graph." : "Latest graph received through /api/ingest."}
      </div>

      <GraphDrawer
        node={selectedNode}
        edges={selectedEdges}
        nodeMap={nodeMap}
        onClose={() => setSelectedId(null)}
        onNavigate={flyTo}
      />
    </div>
  );
}
