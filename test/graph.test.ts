import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  buildNodeMap,
  deptColor,
  getNeighborIds,
  getNodeEdges,
  graphFingerprint,
  MAX_NODES,
  NODE_COLORS,
  parseGraphDoc,
  positionFor,
  searchNodes,
  uniqueDepts,
} from "../src/lib/graph.ts";

const sample: unknown = JSON.parse(readFileSync(new URL("../data/graph.sample.json", import.meta.url), "utf8"));

const node = (over: Record<string, unknown> = {}) => ({
  id: "notes/a", type: "reference", label: "A", x: 1, y: 2, hx: 3, hy: 4, size: 6, dept: null, path: "notes/a.md", excerpt: "", tags: [], ...over,
});
const doc = (nodes: unknown[], edges: unknown[] = []) => ({ nodes, edges, meta: {} });

function parsed(input: unknown) {
  const result = parseGraphDoc(input);
  assert.ok(result.ok, result.ok ? "" : result.error);
  return result.graph;
}

function rejected(input: unknown): string {
  const result = parseGraphDoc(input);
  assert.equal(result.ok, false);
  return result.ok ? "" : result.error;
}

test("the bundled sample graph parses and is internally consistent", () => {
  const graph = parsed(sample);
  assert.ok(graph.nodes.length >= 40);
  const ids = new Set(graph.nodes.map((n) => n.id));
  for (const e of graph.edges) assert.ok(ids.has(e.source) && ids.has(e.target));
  assert.equal(graph.meta.counts.nodes, graph.nodes.length);
  assert.equal(graph.meta.counts.edges, graph.edges.length);
});

test("the sample graph holds demo content only", () => {
  const graph = parsed(sample);
  for (const n of graph.nodes) {
    assert.ok(n.path === null || /^(notes\/|\.claude\/skills\/|night\/jobs\/)/.test(n.path), `unexpected path ${n.path}`);
    assert.ok(!n.path?.startsWith("/"), "no absolute paths");
  }
  assert.ok(!JSON.stringify(sample).includes("/Users/"));
});

test("a graph that is not shaped like a graph is refused", () => {
  assert.match(rejected(null), /object/);
  assert.match(rejected([]), /object/);
  assert.match(rejected({ nodes: [] }), /arrays/);
  assert.match(rejected(doc(["x"])), /not an object/);
  assert.match(rejected(doc([node({ id: "" })])), /no usable id/);
  assert.match(rejected(doc([node(), node()])), /duplicate/);
  assert.match(rejected(doc([node({ type: "weapon" })])), /unknown type/);
  assert.match(rejected(doc([node({ x: "1" })])), /no position/);
  assert.match(rejected(doc([node({ y: Number.NaN })])), /no position/);
  assert.match(rejected(doc([node()], [{ source: "notes/a", target: "ghost", kind: "mentions" }])), /not in the graph/);
  assert.match(rejected(doc([node()], [{ source: "notes/a", target: "notes/a" }])), /source, target and kind/);
  const tooMany = Array.from({ length: MAX_NODES + 1 }, (_, i) => node({ id: `n${i}` }));
  assert.match(rejected(doc(tooMany)), /more than/);
});

test("missing optional fields get safe values, and counts are recomputed", () => {
  const graph = parsed({
    nodes: [
      { id: "a", type: "person", x: 5, y: 6, size: 9999, label: 7, tags: ["ok", 3] },
      node({ id: "b", type: "skill" }),
    ],
    edges: [{ source: "a", target: "b", kind: "uses" }],
    meta: { counts: { nodes: 400, edges: 900 } },
  });
  const a = graph.nodes[0];
  assert.ok(a);
  assert.deepEqual(
    { label: a.label, hx: a.hx, hy: a.hy, size: a.size, dept: a.dept, path: a.path, excerpt: a.excerpt, tags: a.tags },
    { label: "a", hx: 5, hy: 6, size: 40, dept: null, path: null, excerpt: "", tags: ["ok"] }
  );
  assert.equal(graph.edges[0]?.weight, 1);
  assert.deepEqual(graph.meta.counts, { nodes: 2, edges: 1, byType: { person: 1, skill: 1 }, byEdgeKind: { uses: 1 } });
});

test("neighbours, edges, search and departments", () => {
  const graph = parsed(
    doc(
      [
        node({ id: "a", label: "Alpha", dept: "design", tags: ["signage"] }),
        node({ id: "b", label: "Beta", excerpt: "about file naming", dept: "delivery" }),
        node({ id: "c", label: "Gamma" }),
      ],
      [
        { source: "a", target: "b", kind: "mentions" },
        { source: "c", target: "a", kind: "owned_by" },
      ]
    )
  );
  assert.deepEqual([...getNeighborIds("a", graph.edges)].sort(), ["b", "c"]);
  assert.deepEqual([...getNeighborIds("b", graph.edges)], ["a"]);
  assert.equal(getNodeEdges("c", graph.edges).length, 1);
  assert.deepEqual(searchNodes("NAMING", graph.nodes), ["b"]);
  assert.deepEqual(searchNodes("signage", graph.nodes), ["a"]);
  assert.deepEqual(searchNodes("   ", graph.nodes), []);
  assert.deepEqual(uniqueDepts(graph.nodes), ["delivery", "design"]);
  assert.equal(buildNodeMap(graph.nodes).get("c")?.label, "Gamma");
});

test("layout positions, department colours and the fingerprint", () => {
  const graph = parsed(doc([node()]));
  const n = graph.nodes[0];
  assert.ok(n);
  assert.deepEqual(positionFor(n, "force"), { x: 1, y: -2 });
  assert.deepEqual(positionFor(n, "org"), { x: 3, y: -4 });
  const depts = ["delivery", "design"];
  assert.notEqual(deptColor("delivery", depts), deptColor("design", depts));
  assert.equal(deptColor(null, depts), deptColor("unknown", depts));
  const changed = parsed(doc([node({ label: "B" })]));
  assert.notEqual(graphFingerprint(graph), graphFingerprint(changed));
  assert.equal(graphFingerprint(graph), graphFingerprint(parsed(doc([node()]))));
});

test("the colour classes in the stylesheet match the colours the graph is drawn in", () => {
  const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
  for (const [type, colour] of Object.entries(NODE_COLORS)) {
    assert.ok(css.includes(`.dot.t-${type} { background: ${colour}; }`), type);
  }
});

test("no component sets an inline style, which the content security policy would block", () => {
  for (const file of ["components/BrainGraph.tsx", "components/GraphDrawer.tsx", "components/BrainGraphClient.tsx", "components/Nav.tsx", "app/page.tsx", "app/approvals/page.tsx", "app/night-log/page.tsx", "app/signin/page.tsx", "app/layout.tsx"]) {
    const text = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
    assert.ok(!/style=\{/.test(text), file);
  }
});
