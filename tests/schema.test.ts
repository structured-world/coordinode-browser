import { test } from "node:test";
import assert from "node:assert/strict";
import { preview, withObserved } from "../src/cypher/schema.ts";
import { complete } from "@structured-world/coordinode-cypher";
function suggestions(text: string, schema: typeof catalog) {
  return complete(text, text.length, schema).options;
}

const catalog = {
  labels: [
    { name: "Team", properties: ["name"] },
    { name: "Job", properties: ["status"] },
  ],
  relationships: [{ name: "OWNS", properties: ["since"] }],
};

// Resolve the bound variable so unrelated fields do not leak into completion.
test("completion follows node and relationship bindings", () => {
  const prefix = "MATCH (a:`Team`)-[r:OWNS]->(b:Job) RETURN ";
  const names = (expr: string) =>
    suggestions(prefix + expr, catalog).map((s) => s.label);
  assert.deepEqual(names("a."), ["name"]);
  assert.deepEqual(names("r."), ["since"]);
  assert.deepEqual(names("b."), ["status"]);
});

// WITH renames the node. Job and relationship fields must stay out of its list.
test("completion preserves a projected node type", () => {
  const options = suggestions("MATCH (a:Team) WITH a AS t RETURN t.", catalog);
  assert.deepEqual(
    options.map((s) => s.label),
    ["name"],
  );
});

// Names from an open database must stay identifiers even with embedded quotes.
test("previews quote schema identifiers", () => {
  assert.equal(
    preview("A`B", true, "order by"),
    "MATCH p = (a)-[r:`A``B`]->(b) RETURN r.`order by` LIMIT 50",
  );
});

// Result-only fields belong to the current view and must not mutate the catalog.
test("observed properties supplement declared fields", () => {
  const view = withObserved(catalog, [
    { id: "a", caption: "A", kind: "Team", props: { region: "SE", name: "A" } },
  ]);
  assert.deepEqual(view.labels.find((l) => l.name === "Team")?.properties, [
    "name",
    "region",
  ]);
  assert.deepEqual(catalog.labels[0]?.properties, ["name"]);
});
