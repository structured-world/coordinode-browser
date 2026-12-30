import type cytoscape from "cytoscape";
import { aggregate } from "./scene";
import type { Item } from "./graph";

// Aggregate display elements never enter the database projection or the saved layout.
export function unpack(cy: cytoscape.Core) {
  cy.elements(".aggregate").remove();
  cy.elements(".packed").removeClass("packed");
  cy.elements(".overview").removeStyle("font-size").removeClass("overview");
}
export function cluster(
  cy: cytoscape.Core,
  items: Item[],
  shown: Set<string>,
  radius: number,
) {
  const scale = cy.zoom(),
    pan = cy.pan();
  const points = items
    .filter((i) => !i.source && shown.has(i.id))
    .map((i) => {
      const n = cy.getElementById(i.id);
      return {
        id: i.id,
        ...n.renderedPosition(),
        z: 0,
        color: n.data("color") as string,
        fixed: n.locked() || n.selected() || n.grabbed(),
      };
    });
  const scene = aggregate(
    points,
    items.filter((i) => shown.has(i.id)),
    radius,
  );
  const groups = scene.groups.filter((g) => g.members.length > 1);
  cy.batch(() => {
    unpack(cy);
    // Compensate for fit-to-view scaling, capped at twice the normal size for dense maps.
    if (scale * 13 < 11)
      cy.nodes()
        .addClass("overview")
        .style("font-size", Math.min(26, 11 / scale));
    if (scale * 12 < 10)
      cy.edges()
        .addClass("overview")
        .style("font-size", Math.min(24, 10 / scale));
    for (const g of groups) {
      const ids = g.members.map((p) => p.id);
      for (const id of ids) cy.getElementById(id).addClass("packed");
      const size = (36 + Math.min(18, Math.log2(ids.length) * 3)) / scale;
      const segments: Record<string, string | number> = {};
      const colors = [...g.colors].sort((a, b) => b[1] - a[1]);
      colors.forEach(([color, count], i) => {
        if (i >= 16) return;
        segments["pie-" + (i + 1) + "-background-color"] = color;
        segments["pie-" + (i + 1) + "-background-size"] =
          (100 * count) / ids.length;
      });
      const node = cy.add({
        classes: "aggregate",
        locked: true,
        selectable: false,
        data: {
          id: g.id,
          text: String(ids.length),
          size,
          color: "#274656",
          members: ids,
          internal: g.internal,
        },
        position: { x: (g.x - pan.x) / scale, y: (g.y - pan.y) / scale },
      });
      node.style({
        ...segments,
        "pie-hole": "76%",
        "font-size": 14 / scale,
        "border-width": 2 / scale,
      });
    }
    let i = 0;
    for (const a of scene.arcs) {
      if (a.source === a.edges[0]!.source && a.target === a.edges[0]!.target)
        continue;
      const count = a.edges.length;
      cy.add({
        classes: "aggregate",
        selectable: false,
        data: {
          id: "bundle:" + i++,
          source: a.source,
          target: a.target,
          text: count > 1 ? "×" + count : "",
          color: "#72939d",
          size: Math.min(5, 1.3 + Math.log2(count)) / scale,
        },
      }).style({
        "font-size": 11 / scale,
        "arrow-scale": 0.72 / scale,
        "text-background-padding": 2 / scale,
      });
    }
  });
  return groups.length;
}
