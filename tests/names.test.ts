import test from "node:test";
import assert from "node:assert/strict";
import { caption, groups } from "../src/graph/appearance.ts";
import { project, tableRows } from "../src/graph/graph.ts";
import { projectScene, statements } from "../src/graph/scene.ts";

const row = {
  fields: {
    a: "1",
    "a.__label__": "Record",
    "a.category": "7",
    "a.name": "Brook",
    v: "2",
    "v.__label__": "Record",
    "v.category": "7",
    "v.name": "Express",
    b: "3",
    "b.__label__": "Record",
    "b.category": "9",
  },
  nodeTypes: {
    a: { property: "category", name: "Customer" },
    v: { property: "category", name: "Delivered by" },
  },
  paths: {
    p: {
      nodes: ["1", "2", "3"],
      rels: [
        { source: "1", target: "2", edgeType: "From" },
        { source: "2", target: "3", edgeType: "To" },
      ],
    },
  },
};

// Identical stored codes can mean different things even within one result row.
test("style nodes by host type without replacing names, schema or values", () => {
  const items = project([row]);
  assert.deepEqual(
    groups(items).map((g) => g.kind),
    ["Customer", "Delivered by", "Record", "From", "To"],
  );
  const customer = items.find((i) => i.id === row.fields.a)!;
  assert.equal(customer.kind, row.fields["a.__label__"]);
  assert.equal(customer.caption, row.fields["a.name"]);
  assert.equal(caption(customer, "type"), "Customer");
  assert.equal(caption(customer, "field:category"), "Customer");
  assert.equal(customer.props.category, row.fields["a.category"]);
  assert.equal(tableRows([row])[0]!["v.category"], row.fields["v.category"]);
  const unknown = items.find((i) => i.id === row.fields.b)!;
  assert.equal(caption(unknown, "field:category"), row.fields["b.category"]);
});

// The record type labels a derived edge unless the user chooses another field.
test("use named predicates for link records and respect explicit caption choices", () => {
  const view = (field: string) =>
    projectScene(
      project([row]),
      {
        mode: "through",
        incoming: "From",
        outgoing: "To",
        field,
      },
      [row],
    );
  for (const field of ["category", ""]) {
    const scene = view(field);
    const edge = scene.find((i) => i.via === row.fields.v)!;
    assert.equal(edge.caption, "Delivered by");
    assert.equal(caption(edge, "field:category"), "Delivered by");
    assert.equal(
      statements(scene).find((s) => s.edge === edge.id)?.predicate,
      "Delivered by",
    );
    assert.equal(edge.props.category, row.fields["v.category"]);
  }
  assert.equal(view("name").find((i) => i.via)?.caption, "name Express");
});

// Saving a changed category must replace the old type, even if the new code is unknown.
test("refresh application names when a node is projected again", () => {
  const edited = {
    fields: { n: row.fields.a, "n.__label__": "Record", "n.category": "8" },
    paths: {},
    nodeTypes: { n: { property: "category", name: "Supplier" } },
  };
  const replaced = project([edited], project([row]));
  assert.equal(
    replaced.find((i) => i.id === row.fields.a)?.caption,
    "Supplier",
  );
  const raw = project([{ ...edited, nodeTypes: {} }], replaced);
  assert.equal(
    caption(
      raw.find((i) => i.id === row.fields.a)!,
      "type",
    ),
    "Record",
  );
});
