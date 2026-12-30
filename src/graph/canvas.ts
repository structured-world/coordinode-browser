import cytoscape from "cytoscape";
import { unpack } from "./centroids";

export type LayoutName = "auto" | "grid" | "breadthfirst" | "circle" | "cose";
export const font = "system-ui, sans-serif";

export function createCanvas(container: HTMLElement) {
  return cytoscape({
    container,
    minZoom: 0.04,
    maxZoom: 4,
    style: [
      { selector: ".concealed", style: { display: "none" } },
      {
        selector: "node",
        style: {
          label: "data(text)",
          shape: "ellipse",
          width: "data(size)",
          height: "data(size)",
          "background-color": "data(color)",
          "border-width": 3,
          "border-color": "#fff",
          "text-valign": "bottom",
          "text-margin-y": 7,
          "text-background-color": "#fafbf9",
          "text-background-opacity": 0.92,
          "text-background-padding": "2px",
          "font-family": font,
          "font-size": 13,
          "font-weight": 600,
          color: "#173848",
        },
      },
      {
        selector: "edge",
        style: {
          label: "data(text)",
          "curve-style": "bezier",
          "target-arrow-shape": "triangle",
          "target-arrow-color": "data(color)",
          "line-color": "data(color)",
          "arrow-scale": 1.25,
          "text-rotation": "autorotate",
          "font-family": font,
          width: "data(size)",
          "font-size": 12,
          "font-weight": 600,
          color: "#455a69",
          "text-background-color": "#fafbf9",
          "text-background-opacity": 1,
          "text-background-padding": "4px",
        },
      },
      {
        selector: "edge[?virtual]",
        style: {
          "line-style": "dashed",
        },
      },
      { selector: ".packed", style: { visibility: "hidden" } },
      { selector: ".crowded", style: { label: "" } },
      {
        selector: "node.aggregate",
        style: {
          "text-valign": "center",
          "text-margin-y": 0,
          "text-background-opacity": 0,
          color: "#fff",
        },
      },
      {
        selector: "node.pinned",
        style: { "border-color": "#efac31", "border-width": 4 },
      },
      {
        selector: ".route",
        style: {
          "overlay-color": "#f2a511",
          "overlay-opacity": 0.26,
          "overlay-padding": 6,
        },
      },
      {
        selector: ":selected",
        style: {
          "overlay-color": "#0a7980",
          "overlay-opacity": 0.16,
          "overlay-padding": 7,
          "line-color": "#007d74",
        },
      },
    ],
  });
}

export function arrange(cy: cytoscape.Core, layout: LayoutName) {
  unpack(cy);
  const count = cy.nodes(":visible").length;
  if (!count) return;
  cy.resize();
  const circle =
    layout === "circle" ||
    (layout === "auto" && count <= 6 && cy.edges().length > 0);
  // Give automatic layouts room for horizontal captions on wide canvases.
  const aspect = cy.width() / Math.max(1, cy.height());
  const height = 150 * Math.sqrt(count / aspect);
  const bounds =
    layout === "auto" &&
    !circle &&
    cy.edges().length &&
    !cy.nodes(":locked").length &&
    aspect > 1
      ? { boundingBox: { x1: 0, y1: 0, w: height * aspect, h: height } }
      : {};
  // Reserve the chord between nodes for both captions and the arrowhead.
  const space =
    circle && count > 1
      ? {
          radius:
            (Math.max(...cy.nodes(":visible").map((n) => n.width())) + 180) /
            (2 * Math.sin(Math.PI / count)),
        }
      : {};
  cy.elements(":visible")
    .layout({
      ...space,
      ...bounds,
      name:
        layout === "auto"
          ? cy.edges().length
            ? count <= 6
              ? "circle"
              : "cose"
            : "grid"
          : layout,
      animate: false,
      fit: false,
      randomize: true,
      componentSpacing: 65,
      nodeDimensionsIncludeLabels: true,
      idealEdgeLength: () => 160,
      nodeRepulsion: () => 15000,
    })
    .run();
}
