import test from "node:test";
import assert from "node:assert/strict";
import { caption, groups } from "../src/graph/appearance.ts";

const item = {
  kind: "Route",
  caption: "West",
  id: "a",
  props: { name: "West" },
};

// A relationship can have the same type name as a node label.
test("separate style controls and property choices by element type", () => {
  const edge = {
    ...item,
    id: "edge",
    source: item.id,
    target: "b",
    props: { line: "Green" },
  };
  const kinds = groups([edge, item]);
  assert.deepEqual(
    kinds.map((g) => [g.key, ...g.fields]),
    [
      ["node:Route", "name"],
      ["edge:Route", "line"],
    ],
  );
  assert.equal(caption(edge, "field:line"), "Green");
  assert.equal(caption(item, "type"), "Route");
  assert.equal(caption(item, "hidden"), "");
});

// A field seen on another record may be missing from this one.
test("use the automatic caption only for absent fields", () => {
  assert.equal(caption(item, "field:missing"), item.caption);
  assert.equal(caption({ ...item, props: { name: "" } }, "field:name"), "");
});
