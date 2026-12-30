/// <reference path="../types/cytoscape-svg.d.ts" />
import cytoscape from "cytoscape";
import register from "cytoscape-svg";
import { exportFile } from "quasar";
register(cytoscape);

export function saveSvg(cy: cytoscape.Core) {
  const vector = cy as cytoscape.Core & {
    svg(options: { full: boolean; bg: string }): string;
  };
  return exportFile(
    "graph.svg",
    vector.svg({ full: true, bg: "#ffffff" }),
    "image/svg+xml",
  );
}
