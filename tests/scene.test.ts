import test from "node:test";
import assert from "node:assert/strict";
import cytoscape from "cytoscape";
import { cluster } from "../src/graph/centroids.ts";
import { aggregate, projectScene, statements } from "../src/graph/scene.ts";
import { pattern, type Pattern } from "../src/cypher/pattern.ts";
import type { Item } from "../src/graph/graph.ts";

const node = (id: string): Item => ({
  id,
  caption: id,
  kind: "Record",
  props: {},
});
const edge = (source: string, target: string, kind: string): Item => ({
  ...node(source + kind + target),
  source,
  target,
  kind,
});
const points = [41, 43, 130].map((x, i) => ({
  x,
  y: 8,
  z: i,
  id: String(i),
  color: String(i),
  fixed: false,
}));

// A fitted overview must keep captions legible and return to normal size on zoom in.
test("unpacked captions stay readable at overview scale", () => {
  const a = node("left"),
    b = node("right"),
    r = edge(a.id, b.id, "next");
  const cy = cytoscape({
    headless: true,
    styleEnabled: true,
    elements: [a, b, r].map((item) => ({ data: { ...item, text: item.kind } })),
    style: [
      { selector: "node", style: { label: "data(text)", "font-size": 13 } },
      { selector: "edge", style: { "font-size": 12 } },
      { selector: ".crowded", style: { label: "" } },
    ],
  });
  try {
    cy.getElementById(a.id).position({ x: 0, y: 0 });
    cy.getElementById(b.id).position({ x: 440, y: 0 });
    const graph = [a, b, r],
      shown = new Set(graph.map((i) => i.id));
    const fonts = (scale: number) => {
      cy.zoom(scale);
      assert.equal(cluster(cy, graph, shown, 42), 0);
      return [a, r].map((i) =>
        parseFloat(cy.getElementById(i.id).renderedStyle("font-size")),
      );
    };
    // At the distant limit keep the nodes, then restore their names on zoom.
    fonts(0.15);
    assert.equal(cy.nodes().first().style("label"), "");
    assert.deepEqual(fonts(0.5), [12, 12]);
    assert.equal(cy.nodes().first().style("label"), a.kind);
    assert.deepEqual(fonts(1), [13, 12]);
    assert.deepEqual(fonts(2), [16, 14]);
  } finally {
    cy.destroy();
  }
});

// The original edges must stop drawing their labels under the centroid and return on zoom.
test("only the projected links draw captions around a cluster", () => {
  const a = node("a"),
    b = node("b"),
    c = node("c");
  const inside = edge(a.id, b.id, "inside");
  const outer = edge(b.id, c.id, "outside");
  const items = [a, b, c, inside, outer];
  const cy = cytoscape({
    headless: true,
    styleEnabled: true,
    elements: items.map((item) => ({ data: { ...item, text: item.kind } })),
    style: [{ selector: ".packed", style: { visibility: "hidden" } }],
  });
  try {
    cy.getElementById(a.id).position({ x: 0, y: 0 });
    cy.getElementById(b.id).position({ x: 20, y: 0 });
    cy.getElementById(c.id).position({ x: 300, y: 0 });
    const shown = new Set(items.map((item) => item.id));
    assert.equal(cluster(cy, items, shown, 42), 1);
    assert.deepEqual(
      cy
        .edges()
        .filter((e) => e.style("visibility") === "visible")
        .map((e) => e.data("text")),
      [outer.kind],
    );
    cy.zoom(3);
    assert.equal(cluster(cy, items, shown, 42), 0);
    assert.deepEqual(
      cy
        .edges()
        .filter((e) => e.style("visibility") === "visible")
        .map((e) => e.data("text")),
      [inside.kind, outer.kind],
    );
  } finally {
    cy.destroy();
  }
});

// Adjacent pixels across a grid line must coalesce without losing internal or directed edges.
test("centroids preserve color counts, direction and membership across zoom", () => {
  const edges = [
    edge("0", "1", "inside"),
    edge("0", "2", "a"),
    edge("1", "2", "b"),
    edge("2", "0", "c"),
  ];
  const { groups, arcs } = aggregate(points, edges, 42);
  assert.equal(groups.length, 2);
  assert.deepEqual(
    [groups[0]!.x, groups[0]!.y, groups[0]!.z, groups[0]!.internal],
    [42, 8, 0.5, 1],
  );
  assert.deepEqual(
    [...groups[0]!.colors],
    [
      ["0", 1],
      ["1", 1],
    ],
  );
  assert.deepEqual(
    arcs.map((a) => [a.source, a.target, a.edges.length]),
    [
      ["group:0", "2", 2],
      ["2", "group:0", 1],
    ],
  );
  assert.equal(
    aggregate(
      points.map((p) => ({ ...p, x: p.x * 30 })),
      edges,
      42,
    ).arcs.length,
    4,
  );
  assert.equal(
    aggregate(
      points.map((p) => ({ ...p, fixed: p.id === "0" })),
      edges,
      42,
    ).groups.length,
    3,
  );
  assert.equal(aggregate(points, edges, 0).groups.length, 3);
});
// A view may contract degree-two link records, but must keep their identity and any third connection.
test("derived relations keep the underlying record and leave branches intact", () => {
  const items = [
    node("1"),
    { ...node("2"), props: { method: "air" } },
    node("3"),
    edge("1", "2", "A"),
    edge("2", "3", "B"),
  ];
  const rule = {
    mode: "through",
    incoming: "A",
    outgoing: "B",
    field: "method",
  } as const;
  const rows = [{ fields: { v: "2" }, paths: {} }];
  const graph = projectScene(items, rule, rows);
  assert.equal(graph.length, 3);
  assert.equal(graph[2]?.via, "2");
  assert.deepEqual(statements(graph)[0], {
    subject: "1",
    predicate: "method air",
    object: "3",
    link: "3",
    edge: "via:2",
  });
  const branch = [...items, edge("2", "1", "C")];
  assert.deepEqual(projectScene(branch, rule, rows), branch);
});
// With identical predicates, the middle endpoint can appear before both link records.
test("the selected link label controls which records fold", () => {
  const graph = [
    node("b"),
    node("a"),
    node("c"),
    { ...node("x"), kind: "Transfer" },
    { ...node("y"), kind: "Transfer" },
    edge("a", "x", "NEXT"),
    edge("x", "b", "NEXT"),
    edge("b", "y", "NEXT"),
    edge("y", "c", "NEXT"),
  ];
  const { lens } = pattern({
    mode: "through",
    via: "Transfer",
    first: "NEXT",
    second: "NEXT",
    field: "",
    start: "",
    end: "",
    direction: "out",
    limit: 20,
    property: "",
    condition: "present",
    value: "",
  });
  const items = projectScene(
    graph,
    lens,
    ["x", "y"].map((v) => ({ fields: { v }, paths: {} })),
  );
  assert.deepEqual(
    items.filter((i) => i.via).map((i) => [i.source, i.via, i.target]),
    [
      ["a", "x", "b"],
      ["b", "y", "c"],
    ],
  );
});

// ID-like literals are just values until a specific source field and target label are chosen.
test("reference projection is explicit and exact for 64-bit IDs", () => {
  const id = "9007199254740993";
  const items = [
    { ...node("1"), props: { ref: id } },
    node(id),
    node("9007199254740992"),
  ];
  const rule = {
    mode: "reference",
    field: "ref",
    label: "Record",
    target: "Record",
  } as const;
  assert.equal(projectScene(items, rule, []).at(-1)?.target, id);
  assert.deepEqual(
    projectScene(items, { ...rule, target: "Wrong" }, []),
    items,
  );
});
// Cypher delimiters in labels and search terms must remain part of the quoted data.
test("builder quotes identifiers and text", () => {
  const form: Pattern = {
    mode: "nodes",
    start: "Odd`Type",
    field: "",
    property: "key",
    condition: "equals",
    value: 'a"b',
    direction: "out",
    end: "",
    first: "",
    second: "",
    limit: 12,
    via: "",
  };
  assert.equal(
    pattern(form).query,
    'MATCH (a:`Odd``Type`) WHERE a.`key` = "a\\"b" RETURN a LIMIT 12',
  );
  assert.throws(() => pattern({ ...form, limit: 501 }));
});
