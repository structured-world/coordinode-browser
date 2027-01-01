import { identifier as quote, type Item, type Row } from "../graph/graph";
import type { Scalar } from "../graph/properties";
type Entry = {
  name: string;
  properties: string[];
  types?: Record<string, string>;
  revision?: string;
  count?: bigint | undefined;
  discriminator?: string | undefined;
};
export type Schema = {
  labels: Entry[];
  relationships: Entry[];
  procedures?: { name: string; signature: string; description: string }[];
};
export type LoadSchema = (signal: AbortSignal) => Promise<Schema>;
export const listProcedures = "CALL dbms.procedures()";
const scalarNames: Partial<Record<string, Scalar>> = {
  STRING: "String",
  INT: "Integer",
  INT64: "Integer",
  BOOL: "Boolean",
  FLOAT: "Float",
  FLOAT64: "Float",
  TIMESTAMP: "Timestamp (µs)",
};
export function scalarType(type: string | undefined) {
  if (type && Object.hasOwn(scalarNames, type)) return scalarNames[type];
}

// Missing properties can be legitimate on schemaless records. Only flag contradictory types.
export function conflicts(schema: Schema, rows: Row[]) {
  const labels = new Map(schema.labels.map((e) => [e.name, e]));
  const edges = new Map(schema.relationships.map((e) => [e.name, e]));
  const seen = new Map<string, Set<Scalar>>();
  for (const { fields, types } of rows) {
    if (!types) continue;
    for (const [key, value] of Object.entries(types)) {
      const dot = key.indexOf(".");
      if (dot < 0) continue;
      const variable = key.slice(0, dot),
        property = key.slice(dot + 1);
      if (property.startsWith("__")) continue;
      const node = fields[variable + ".__label__"];
      const name = node ?? fields[variable + ".__type__"];
      if (!name) continue;
      const entry = (node ? labels : edges).get(name);
      const field = (node ? "Node " : "Edge ") + name + "." + property;
      let kinds = seen.get(field);
      if (!kinds) {
        kinds = new Set();
        const declared = scalarType(entry?.types?.[property]);
        if (declared) kinds.add(declared);
        seen.set(field, kinds);
      }
      kinds.add(value);
    }
  }
  return [...seen]
    .filter(([, kinds]) => kinds.size > 1)
    .map(([field, kinds]) => field + " · " + [...kinds].join(" / "));
}

export function withObserved(schema: Schema, items: Item[]): Schema {
  function collect(entries: Entry[], edge: boolean) {
    const fields = new Map(entries.map((e) => [e.name, new Set(e.properties)]));
    for (const item of items) {
      if (Boolean(item.source) !== edge) continue;
      const props = fields.get(item.kind);
      if (props) for (const key of Object.keys(item.props)) props.add(key);
    }
    return entries
      .map((e) => ({ ...e, properties: [...fields.get(e.name)!].sort() }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  return {
    ...schema,
    labels: collect(schema.labels, false),
    relationships: collect(schema.relationships, true),
  };
}

export function preview(name: string, edge: boolean, key?: string) {
  const pattern = edge
    ? "p = (a)-[r:" + quote(name) + "]->(b)"
    : "(n:" + quote(name) + ")";
  const projection =
    key !== undefined
      ? (edge ? "r." : "n.") + quote(key)
      : edge
        ? "p, a, r, b"
        : "n";
  return "MATCH " + pattern + " RETURN " + projection + " LIMIT 50";
}
