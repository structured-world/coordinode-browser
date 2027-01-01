import { aggregate } from "../src/graph/scene.ts";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";

// Keep a fixed screen and increasing density. This times projection, not GPU drawing.
const count = Number(process.argv[2]);
const fanout = Number(process.argv[3]);
if (![10000, 100000, 1000000].includes(count) || ![1, 4, 16].includes(fanout))
  throw Error(
    "Choose 10000, 100000 or 1000000 nodes and 1, 4 or 16 outgoing edges",
  );
const points = Array.from({ length: count }, (_, i) => ({
  id: String(i),
  x: (i * 433) % 1280,
  y: (i * 179 + Math.floor(i / 1280)) % 720,
  z: 0,
  fixed: false,
  color: i % 2 ? "#007569" : "#466bc4",
}));
const edges = Array.from({ length: count * fanout }, (_, i) => ({
  source: points[Math.floor(i / fanout)].id,
  target: points[(Math.floor(i / fanout) + 1 + (i % fanout) * 47) % count].id,
}));
function frame(action, visible, radius) {
  const start = performance.now();
  const scene = aggregate(visible, edges, radius);
  const ms = performance.now() - start;
  assert.equal(
    scene.groups.reduce((n, g) => n + g.members.length, 0),
    visible.length,
  );
  console.log(
    JSON.stringify({
      nodes: count,
      edges: edges.length,
      action,
      ms: Math.round(ms * 10) / 10,
      groups: scene.groups.length,
      rssMiB: Math.round(process.memoryUsage.rss() / 1048576),
    }),
  );
  return scene.groups.reduce((largest, g) =>
    largest.members.length > g.members.length ? largest : g,
  ).members;
}
frame("initial", points, 42);
for (const p of points) {
  p.x += 16;
  p.y += 11;
}
frame("pan", points, 42);
points[0].fixed = true;
frame("select", points, 42);
const members = frame("zoom", points, 24);
for (const p of members) p.fixed = true;
frame("open group", points, 24);
for (const p of members) p.fixed = false;
points[0].fixed = true;
frame(
  "filter",
  points.filter((_, i) => !(i % 2)),
  24,
);
