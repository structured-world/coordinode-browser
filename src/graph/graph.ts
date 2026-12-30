import type { Scalar } from "./properties";
import type { NodeType } from "../protos/inspect";
import type { PropertyValue } from "../protos/coordinode/v1/common/types";
export interface Hop {
  source: string;
  target: string;
  edgeType: string;
  discriminator?: string;
}
export interface Path {
  nodes: string[];
  rels: Hop[];
}
export interface Row {
  nodeTypes?: Record<string, NodeType>;
  types?: Record<string, Scalar>;
  fields: Record<string, string>;
  paths: Record<string, Path>;
}
export type Explain = (query: string, signal: AbortSignal) => Promise<string>;
export type Execute = (
  query: string,
  signal: AbortSignal,
  parameters?: Record<string, PropertyValue>,
) => Promise<{
  rows: Row[];
  committed: boolean;
  executionMs?: number | undefined;
}>;
export type Item = {
  id: string;
  kind: string;
  nodeType?: NodeType;
  caption: string;
  props: Record<string, string>;
  types?: Record<string, Scalar>;
  parallel?: boolean;
  via?: string;
  source?: string;
  target?: string;
};

export function displayKind(item: Item) {
  return !item.source && item.nodeType ? item.nodeType.name : item.kind;
}

export function displayProperty(item: Item, key: string) {
  return item.nodeType?.property === key
    ? item.nodeType.name
    : item.props[key]!;
}

export const links = "MATCH p = (a)-[r]->(b) RETURN p, a, r, b LIMIT 50";
export const nodes = "MATCH (n) RETURN n LIMIT 50";
export type Direction = "both" | "out" | "in";
export function identifier(name: string) {
  return "`" + name.replaceAll("`", "``") + "`";
}
export function nodeId(id: string) {
  if (!/^[0-9]+$/.test(id)) throw Error("Invalid node identifier");
  return id;
}
export function arrows(direction: Direction, body: string) {
  return (
    (direction === "in" ? "<-" : "-") +
    "[" +
    body +
    "]" +
    (direction === "out" ? "->" : "-")
  );
}
export function shortestPath(
  start: string,
  end: string,
  direction: Direction,
  type: string,
) {
  return (
    "MATCH (a) WHERE id(a) = " +
    nodeId(start) +
    " MATCH (b) WHERE id(b) = " +
    nodeId(end) +
    " MATCH p = shortestPath((a)" +
    arrows(direction, (type ? ":" + identifier(type) : "") + "*..10") +
    "(b)) RETURN p, a, b LIMIT 1"
  );
}
export function neighbors(
  id: string,
  direction: Direction = "both",
  type = "",
) {
  return (
    "MATCH p = (a)" +
    arrows(direction, "r" + (type ? ":" + identifier(type) : "")) +
    "(b) WHERE id(a) = " +
    nodeId(id) +
    " RETURN p, a, r, b LIMIT 50"
  );
}

export function project(rows: Row[], previous: Item[] = []) {
  const graph = new Map(previous.map((item) => [item.id, item]));
  function node(
    id: string,
    kind?: string,
    props: Record<string, string> = {},
    nodeType?: NodeType,
  ) {
    if (!id) return;
    const old = graph.get(id);
    if (!kind && old) return;
    graph.set(id, {
      id,
      kind: kind ?? "Node",
      ...(nodeType && { nodeType }),
      caption:
        props.name ??
        props.title ??
        props.label ??
        nodeType?.name ??
        (kind ? kind + " " + id : id),
      props,
    });
  }
  for (const { fields, paths, types, nodeTypes } of rows) {
    const properties = (name: string) =>
      Object.fromEntries(
        Object.entries(fields)
          .filter(
            ([key]) =>
              key.startsWith(name + ".") &&
              !key.slice(name.length + 1).startsWith("__"),
          )
          .map(([key, v]) => [key.slice(name.length + 1), v]),
      );
    const relationships: {
      hop: Hop;
      props: Record<string, string>;
      name: string;
    }[] = [];
    for (const [key, value] of Object.entries(fields)) {
      const name = key.slice(0, key.indexOf("."));
      const id = fields[name],
        source = fields[name + ".__src__"],
        target = fields[name + ".__tgt__"];
      if (key === name + ".__label__" && id) {
        const props = properties(name);
        const type =
          nodeTypes && Object.hasOwn(nodeTypes, name)
            ? nodeTypes[name]
            : undefined;
        node(
          id,
          value,
          props,
          type && Object.hasOwn(props, type.property) ? type : undefined,
        );
      }
      if (key === name + ".__type__" && source && target) {
        relationships.push({
          name,
          hop: { source, target, edgeType: value },
          props: properties(name),
        });
      }
    }
    const hops = Object.values(paths).flatMap((path) => {
      for (const id of path.nodes) node(id);
      return path.rels;
    });
    const same = (a: Hop, b: Hop) =>
      a.source === b.source &&
      a.target === b.target &&
      a.edgeType === b.edgeType;
    function edge(h: Hop, rel?: (typeof relationships)[number]) {
      node(h.source);
      node(h.target);
      const id = JSON.stringify([
        h.source,
        h.edgeType,
        h.target,
        h.discriminator,
      ]);
      if (!rel && graph.has(id)) return;
      graph.set(id, {
        id,
        kind: h.edgeType,
        caption: h.edgeType,
        source: h.source,
        target: h.target,
        parallel: h.discriminator !== undefined,
        types: Object.fromEntries(
          Object.entries(types ?? {})
            .filter(
              ([k]) =>
                rel &&
                k.startsWith(rel.name + ".") &&
                Object.hasOwn(rel.props, k.slice(rel.name.length + 1)),
            )
            .map(([k, t]) => [k.slice(k.indexOf(".") + 1), t]),
        ),
        props: {
          ...(h.discriminator !== undefined
            ? { discriminator: h.discriminator }
            : {}),
          ...rel?.props,
        },
      });
    }
    for (const h of hops) {
      const match = relationships.filter((r) => same(h, r.hop));
      edge(h, match.length === 1 ? match[0] : undefined);
    }
    for (const r of relationships)
      if (!hops.some((h) => same(h, r.hop))) edge(r.hop, r);
  }
  return [...graph.values()];
}

export function tableRows(rows: Row[]) {
  return rows.map(({ fields, paths }) => ({
    ...fields,
    ...Object.fromEntries(
      Object.entries(paths).map(([k, p]) => [k, JSON.stringify(p)]),
    ),
  }));
}
