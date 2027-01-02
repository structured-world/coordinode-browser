import type cytoscape from "cytoscape";
import { aggregate, type Group } from "./scene";
import { CaptionSpace } from "./captions";
import type { Item } from "./graph";

// Aggregate display elements never enter the database projection or the saved layout.
export function unpack(cy: cytoscape.Core) {
  cy.elements(".aggregate").remove();
  cy.elements(".packed").removeClass("packed");
  cy.elements(".crowded").removeClass("crowded");
  cy.elements(".overview")
    .removeStyle("font-size text-margin-y")
    .removeClass("overview");
}

// Use the rotated label bounds measured by the renderer. A caption that
// has no clear spot along its edge returns on the next zoom or layout.
function placeLinks(cy: cytoscape.Core) {
  const space = new CaptionSpace();
  for (const n of cy.nodes(":visible"))
    space.reserve(n.renderedBoundingBox({ includeOverlays: false }));
  const changes: {
    edge: cytoscape.EdgeSingular;
    offset: number | undefined;
  }[] = [];
  for (const edge of cy.edges(":visible")) {
    if (!edge.style("label")) continue;
    const box = edge.renderedBoundingBox({
      includeEdges: false,
      includeOverlays: false,
    });
    if (!box.w || !box.h || space.place(box)) continue;
    const offset = [-14, 14].find((d) =>
      space.place({ ...box, y1: box.y1 + d, y2: box.y2 + d }),
    );
    changes.push({ edge, offset });
  }
  cy.batch(() => {
    for (const { edge, offset } of changes) {
      edge.addClass("overview");
      if (offset !== undefined) edge.style("text-margin-y", offset / cy.zoom());
      else edge.addClass("crowded");
    }
  });
}
export function cluster(
  cy: cytoscape.Core,
  items: Item[],
  shown: Set<string>,
  radius: number,
  transition?: (groups: Group[]) => void,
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
  transition?.(scene.groups);
  cy.batch(() => {
    unpack(cy);
    if (scale * 13 < 12 || scale * 13 > 16)
      cy.nodes()
        .addClass("overview")
        .style("font-size", (scale < 1 ? 12 : 16) / scale);
    if (scale < 1 || scale * 12 > 14)
      cy.edges()
        .addClass("overview")
        .style("font-size", (scale < 1 ? 12 : 14) / scale);
    if (scale < 0.2)
      cy.elements(":unselected").not(".pinned").addClass("crowded");
    for (const g of groups) {
      const ids = g.members.map((p) => p.id);
      for (const id of ids) {
        const node = cy.getElementById(id);
        node.addClass("packed");
        node.connectedEdges().addClass("packed");
      }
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
      const first = cy.getElementById(a.edges[0]!.id);
      cy.add({
        classes: "aggregate",
        selectable: false,
        data: {
          id: "bundle:" + i++,
          source: a.source,
          target: a.target,
          text:
            count > 1 ? "×" + count : scale >= 0.2 ? first.data("text") : "",
          color: count > 1 ? "#72939d" : first.data("color"),
          virtual: count === 1 && !!a.edges[0]!.via,
          size: Math.min(5, 1.3 + Math.log2(count)) / scale,
        },
      }).style({
        "font-size": 12 / scale,
        "arrow-scale": 0.72 / scale,
        "text-background-padding": 2 / scale,
      });
    }
  });
  placeLinks(cy);
  return groups.length;
}
