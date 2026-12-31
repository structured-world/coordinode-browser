import assert from "node:assert/strict";
import test from "node:test";
import { neighbors, project, tableRows, type Row } from "../src/graph/graph.ts";

// A shortest path without a projected variable should retain previously loaded fields.
test("a path keeps known relationship data and editable fields", () => {
  const paths = {
    p: {
      nodes: ["a", "b"],
      rels: [{ source: "a", target: "b", edgeType: "Flight" }],
    },
  };
  const items = project([
    {
      paths,
      fields: {
        "r.__src__": "a",
        "r.__tgt__": "b",
        "r.__type__": "Flight",
        "r.code": "AF",
      },
      types: { "r.code": "String", "r.__type__": "String" },
    },
  ]);
  const edge = project([{ paths, fields: {} }], items).find((i) => i.source);
  assert.deepEqual(edge?.props, { code: "AF" });
  assert.deepEqual(edge?.types, { code: "String" });
});

// Keep uint64 identity, stored direction and distinct parallel edges on a reverse hop.
test("a repeated expansion preserves oriented parallel relationships", () => {
  const a = "9007199254740993",
    b = "9007199254740992";
  const path = (discriminator: string) => ({
    fields: { a, "a.__label__": "Account", "a.name": "Ada" },
    paths: {
      p: {
        nodes: [a, b],
        rels: [{ source: b, target: a, edgeType: "OWNS", discriminator }],
      },
    },
  });
  const rows = [path(""), path("2025")];
  const graph = project(rows);
  assert.deepEqual(project(rows, graph), graph);
  assert.deepEqual(
    graph
      .filter((item) => item.source)
      .map((edge) => [edge.source, edge.target, edge.props.discriminator]),
    [
      [b, a, ""],
      [b, a, "2025"],
    ],
  );
  assert.equal(graph.find((item) => item.id === a)?.caption, "Ada");
  assert.equal(
    neighbors(a),
    "MATCH p = (a)-[r]-(b) WHERE id(a) = " + a + " RETURN p, a, r, b LIMIT 50",
  );
  assert.throws(() => neighbors("1 DELETE a"), /Invalid node identifier/);
});

function route(discriminator: string, direction: string) {
  const hop = { source: "a", target: "b", edgeType: "Route", discriminator };
  return {
    paths: { p: { nodes: ["a", "b"], rels: [hop] } },
    fields: {
      "r.__src__": hop.source,
      "r.__tgt__": hop.target,
      "r.__type__": hop.edgeType,
      "r.direction": direction,
    },
    types: { "r.direction": "String" },
  } satisfies Row;
}

// RETURN p, q, r cannot bind r to either parallel hop by endpoints and type alone.
test("parallel paths do not share projected properties or editable types", () => {
  const north = route("A", "north");
  const south = route("B", "south");
  const row = { ...north, paths: { p: north.paths.p, q: south.paths.p } };
  const edges = project([row]).filter((item) => item.source);
  assert.deepEqual(
    edges.map(({ props, types }) => ({ props, types })),
    [
      { props: { discriminator: "A" }, types: {} },
      { props: { discriminator: "B" }, types: {} },
    ],
  );
  assert.equal(tableRows([row])[0]!["r.direction"], "north");
  const known = project([north, south]);
  assert.deepEqual(
    known.filter((i) => i.source).map((i) => i.props.direction),
    ["north", "south"],
  );
  assert.deepEqual(project([row], known), known);
});

// A repeated identity is still unique, even beside ambiguous hops in the other direction.
test("resolve repeated path hops independently of the reverse relationship", () => {
  const row = route("", "north");
  const back = { source: "b", target: "a", edgeType: "Route" };
  const paths = {
    p: row.paths.p,
    q: row.paths.p,
    loop: {
      nodes: ["b", "a", "b"],
      rels: [back, { ...back, discriminator: "" }],
    },
  };
  const fields = {
    ...row.fields,
    "s.__src__": back.source,
    "s.__tgt__": back.target,
    "s.__type__": back.edgeType,
    "s.direction": "south",
  };
  const edges = project([{ ...row, fields, paths }]).filter((i) => i.source);
  assert.deepEqual(
    edges.map(({ props, types }) => ({ props, types })),
    [
      {
        props: { discriminator: "", direction: "north" },
        types: { direction: "String" },
      },
      { props: {}, types: {} },
      { props: { discriminator: "" }, types: {} },
    ],
  );
});

// Two candidate variables must not be assigned by return order. A standalone edge still renders.
test("a single hop cannot choose between two relationship variables", () => {
  const row = route("A", "north");
  const fields = {
    ...row.fields,
    "s.__src__": "a",
    "s.__tgt__": "b",
    "s.__type__": "Route",
    "s.direction": "south",
    "t.__src__": "a",
    "t.__tgt__": "b",
    "t.__type__": "Flight",
    "t.code": "AF",
  };
  const edges = project([{ ...row, fields }]).filter((i) => i.source);
  assert.deepEqual(
    edges.map((i) => [i.kind, i.props]),
    [
      ["Route", { discriminator: "A" }],
      ["Flight", { code: "AF" }],
    ],
  );
});

// A path with zero hops represents one vertex. Scalars alone are tabular.
test("distinguish isolated nodes from scalar projections", () => {
  assert.deepEqual(project([{ fields: { total: "42" }, paths: {} }]), []);
  assert.deepEqual(
    project([{ fields: {}, paths: { p: { nodes: ["42"], rels: [] } } }]).map(
      (n) => n.id,
    ),
    ["42"],
  );
});
