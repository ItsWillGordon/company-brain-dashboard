// Graph helpers shared by the server page, the API route and the client view.
// No imports with side effects, so the tests can load this file directly.

import { NODE_TYPES } from "./types.ts";
import type { GraphDoc, GraphEdge, GraphNode, NodeType } from "./types.ts";

const TYPES: readonly string[] = NODE_TYPES;

export const NODE_COLORS: Record<NodeType, string> = {
  department: "#f05e7a",
  person: "#e8b84b",
  project: "#e86f3a",
  playbook: "#a766c8",
  meeting: "#4bc8c8",
  reference: "#8899aa",
  skill: "#5bad72",
  job: "#4b7fcc",
};

export const FALLBACK_COLOR = "#8899aa";

const DEPT_PALETTE = ["#f05e7a", "#4b7fcc", "#5bad72", "#e8b84b", "#4bc8c8", "#a766c8"];

/** Colour for a department in org view, stable for a given list of departments. */
export function deptColor(dept: string | null | undefined, allDepts: readonly string[]): string {
  if (!dept) return FALLBACK_COLOR;
  const index = allDepts.indexOf(dept);
  return index < 0 ? FALLBACK_COLOR : (DEPT_PALETTE[index % DEPT_PALETTE.length] ?? FALLBACK_COLOR);
}

// ─── Parsing ──────────────────────────────────────────────────────────────────
// The graph arrives as JSON from a file or from the ingest endpoint. Nothing
// is trusted until it has been through here.

export const MAX_NODES = 5000;
export const MAX_EDGES = 20000;

export type ParseResult =
  | { ok: true; graph: GraphDoc }
  | { ok: false; error: string };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function finite(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function text(v: unknown, max: number): string {
  return typeof v === "string" ? v.slice(0, max) : "";
}

function countBy<T>(items: readonly T[], keyOf: (item: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const item of items) {
    const key = keyOf(item);
    out[key] = (out[key] ?? 0) + 1;
  }
  return out;
}

export function parseGraphDoc(input: unknown): ParseResult {
  if (!isRecord(input)) return { ok: false, error: "graph must be an object" };
  const rawNodes = input["nodes"];
  const rawEdges = input["edges"];
  if (!Array.isArray(rawNodes) || !Array.isArray(rawEdges)) {
    return { ok: false, error: "graph needs nodes and edges arrays" };
  }
  if (rawNodes.length > MAX_NODES) return { ok: false, error: `more than ${MAX_NODES} nodes` };
  if (rawEdges.length > MAX_EDGES) return { ok: false, error: `more than ${MAX_EDGES} edges` };

  const nodes: GraphNode[] = [];
  const ids = new Set<string>();
  for (const [i, raw] of rawNodes.entries()) {
    if (!isRecord(raw)) return { ok: false, error: `node ${i} is not an object` };
    const id = raw["id"];
    if (typeof id !== "string" || id === "" || id.length > 300) return { ok: false, error: `node ${i} has no usable id` };
    if (ids.has(id)) return { ok: false, error: `duplicate node id ${id}` };
    const type = raw["type"];
    if (typeof type !== "string" || !TYPES.includes(type)) return { ok: false, error: `node ${id} has unknown type` };
    if (!finite(raw["x"]) || !finite(raw["y"])) return { ok: false, error: `node ${id} has no position` };
    ids.add(id);
    nodes.push({
      id,
      type: type as NodeType,
      label: text(raw["label"], 200) || id,
      x: raw["x"],
      y: raw["y"],
      // A graph without org-chart positions still draws: it falls back to x and y.
      hx: finite(raw["hx"]) ? raw["hx"] : raw["x"],
      hy: finite(raw["hy"]) ? raw["hy"] : raw["y"],
      size: finite(raw["size"]) ? Math.min(40, Math.max(2, raw["size"])) : 6,
      dept: typeof raw["dept"] === "string" ? raw["dept"].slice(0, 100) : null,
      path: typeof raw["path"] === "string" ? raw["path"].slice(0, 400) : null,
      excerpt: text(raw["excerpt"], 300),
      tags: Array.isArray(raw["tags"])
        ? raw["tags"].filter((t): t is string => typeof t === "string").slice(0, 20)
        : [],
    });
  }

  const edges: GraphEdge[] = [];
  for (const [i, raw] of rawEdges.entries()) {
    if (!isRecord(raw)) return { ok: false, error: `edge ${i} is not an object` };
    const { source, target, kind } = raw;
    if (typeof source !== "string" || typeof target !== "string" || typeof kind !== "string") {
      return { ok: false, error: `edge ${i} needs source, target and kind` };
    }
    if (!ids.has(source) || !ids.has(target)) return { ok: false, error: `edge ${i} points at a node that is not in the graph` };
    edges.push({ source, target, kind: kind.slice(0, 40), weight: finite(raw["weight"]) ? raw["weight"] : 1 });
  }

  const meta = isRecord(input["meta"]) ? input["meta"] : {};
  return {
    ok: true,
    graph: {
      nodes,
      edges,
      // Counts are recomputed, so they can't disagree with what is drawn.
      meta: {
        counts: {
          nodes: nodes.length,
          edges: edges.length,
          byType: countBy(nodes, (n) => n.type),
          byEdgeKind: countBy(edges, (e) => e.kind),
        },
        unresolvedLinks: finite(meta["unresolvedLinks"]) ? meta["unresolvedLinks"] : undefined,
        generatedBy: text(meta["generatedBy"], 100) || undefined,
      },
    },
  };
}

// ─── Lookups used by the view ─────────────────────────────────────────────────

export function buildNodeMap(nodes: readonly GraphNode[]): Map<string, GraphNode> {
  return new Map(nodes.map((n) => [n.id, n]));
}

/** Ids of every node joined to this one, in either direction. */
export function getNeighborIds(nodeId: string, edges: readonly GraphEdge[]): Set<string> {
  const neighbours = new Set<string>();
  for (const e of edges) {
    if (e.source === nodeId) neighbours.add(e.target);
    if (e.target === nodeId) neighbours.add(e.source);
  }
  return neighbours;
}

export function getNodeEdges(nodeId: string, edges: readonly GraphEdge[]): GraphEdge[] {
  return edges.filter((e) => e.source === nodeId || e.target === nodeId);
}

export function searchNodes(query: string, nodes: readonly GraphNode[]): string[] {
  const q = query.trim().toLowerCase();
  if (q === "") return [];
  return nodes
    .filter(
      (n) =>
        n.label.toLowerCase().includes(q) ||
        n.excerpt.toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q)) ||
        n.id.toLowerCase().includes(q)
    )
    .map((n) => n.id);
}

export function uniqueDepts(nodes: readonly GraphNode[]): string[] {
  const set = new Set<string>();
  for (const n of nodes) if (n.dept) set.add(n.dept);
  return [...set].sort();
}

export type LayoutMode = "force" | "org";

/** Where a node sits in the given layout. Screen y grows downward, so y is flipped. */
export function positionFor(n: GraphNode, mode: LayoutMode): { x: number; y: number } {
  return mode === "org" ? { x: n.hx, y: -n.hy } : { x: n.x, y: -n.y };
}

const EDGE_KIND_LABELS: Record<string, string> = {
  mentions: "Mentions",
  owned_by: "Owned by",
  uses: "Uses",
  in_dept: "In department",
  related: "Related",
  attended_by: "Attended by",
};

export function edgeKindLabel(kind: string): string {
  return EDGE_KIND_LABELS[kind] ?? kind.replace(/_/g, " ");
}

/** A short tag for a graph, used as an ETag. Changes when the content does. */
export function graphFingerprint(graph: GraphDoc): string {
  let hash = 2166136261;
  const mix = (s: string) => {
    for (let i = 0; i < s.length; i++) {
      hash ^= s.charCodeAt(i);
      hash = Math.imul(hash, 16777619) >>> 0;
    }
  };
  for (const n of graph.nodes) mix(`${n.id}|${n.label}|${n.x}|${n.y}|${n.excerpt}`);
  for (const e of graph.edges) mix(`${e.source}>${e.target}:${e.kind}:${e.weight}`);
  return hash.toString(16).padStart(8, "0");
}
