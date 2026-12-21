"use client";

// Side panel for the selected node: what it is, and what it is joined to.
// Text from the graph is rendered as plain text, never as HTML. Colours come
// from classes in globals.css, so the page needs no inline styles.

import { edgeKindLabel } from "@/lib/graph";
import type { GraphEdge, GraphNode } from "@/lib/types";

function groupByKind(nodeId: string, edges: readonly GraphEdge[], nodeMap: ReadonlyMap<string, GraphNode>) {
  const groups = new Map<string, GraphNode[]>();
  for (const e of edges) {
    const peer = nodeMap.get(e.source === nodeId ? e.target : e.source);
    if (!peer) continue;
    const list = groups.get(e.kind) ?? [];
    if (!list.some((n) => n.id === peer.id)) list.push(peer);
    groups.set(e.kind, list);
  }
  return [...groups.entries()];
}

export default function GraphDrawer({
  node,
  edges,
  nodeMap,
  onClose,
  onNavigate,
}: {
  node: GraphNode | null;
  edges: readonly GraphEdge[];
  nodeMap: ReadonlyMap<string, GraphNode>;
  onClose: () => void;
  onNavigate: (nodeId: string) => void;
}) {
  if (!node) return null;
  const groups = groupByKind(node.id, edges, nodeMap);

  return (
    <aside className="drawer" aria-label="Selected note">
      <button type="button" className="btn close" onClick={onClose} aria-label="Close">
        Close
      </button>
      <span className="chip">
        <span className={`dot t-${node.type}`} />
        {node.type}
      </span>
      <h2>{node.label}</h2>
      {node.path && <p className="muted">{node.path}</p>}
      {node.excerpt && <p className="gap-small">{node.excerpt}</p>}
      {node.tags.length > 0 && (
        <div className="row gap-small">
          {node.tags.map((tag) => (
            <span className="badge" key={tag}>
              {tag}
            </span>
          ))}
        </div>
      )}
      {groups.length === 0 && <p className="muted gap-small">No links yet.</p>}
      {groups.map(([kind, peers]) => (
        <section key={kind}>
          <h3>
            {edgeKindLabel(kind)} ({peers.length})
          </h3>
          <ul>
            {peers.map((peer) => (
              <li key={peer.id}>
                <button type="button" onClick={() => onNavigate(peer.id)}>
                  <span className={`dot t-${peer.type}`} />
                  {peer.label}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </aside>
  );
}
