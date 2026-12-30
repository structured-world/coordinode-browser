import { identifier as quote, arrows, type Direction } from "../graph/graph";
import type { Lens } from "../graph/scene";
export type Pattern = {
  mode: "nodes" | "links" | "reference" | "through";
  start: string;
  end: string;
  via: string;
  first: string;
  second: string;
  field: string;
  direction: Direction;
  limit: number;
  property: string;
  condition: "present" | "equals" | "contains" | "integer";
  value: string;
};
export function pattern(p: Pattern): { query: string; lens: Lens } {
  const label = (s: string) => (s ? ":" + quote(s) : "");
  const a = "(a" + label(p.start) + ")",
    b = "(b" + label(p.end) + ")";
  const field = "a." + quote(p.property);
  if (!Number.isInteger(p.limit) || p.limit < 1 || p.limit > 500)
    throw Error("Choose a limit from 1 to 500");
  if (p.property && p.condition === "integer" && !/^-?\d{1,19}$/.test(p.value))
    throw Error("Enter an integer");
  const checks = {
    present: field + " IS NOT NULL",
    equals: field + " = " + JSON.stringify(p.value),
    contains: field + " CONTAINS " + JSON.stringify(p.value),
    integer: field + " = " + p.value,
  };
  const filter = p.property ? " WHERE " + checks[p.condition] : "";
  const limit = " LIMIT " + p.limit;
  let lens: Lens = { mode: "stored" };
  switch (p.mode) {
    case "nodes":
      return { query: "MATCH " + a + filter + " RETURN a" + limit, lens };
    case "links":
      return {
        query:
          "MATCH p = " +
          a +
          arrows(p.direction, "r" + label(p.first)) +
          b +
          filter +
          " RETURN p, a, r, b" +
          limit,
        lens,
      };
    case "reference": {
      if (!p.start || !p.field || !p.end)
        throw Error("Choose both labels and the ID field");
      lens = { mode: p.mode, label: p.start, field: p.field, target: p.end };
      return {
        query:
          "MATCH " +
          a +
          filter +
          " WITH a" +
          limit +
          " MATCH " +
          b +
          " WHERE id(b) = a." +
          quote(p.field) +
          " RETURN a, b",
        lens,
      };
    }
    case "through": {
      if (!p.first || !p.second) throw Error("Choose both relationship types");
      lens = {
        mode: p.mode,
        incoming: p.first,
        outgoing: p.second,
        field: p.field,
      };
      return {
        query:
          "MATCH " +
          a +
          "-[x" +
          label(p.first) +
          "]->(v" +
          label(p.via) +
          ")-[y" +
          label(p.second) +
          "]->" +
          b +
          filter +
          " RETURN a, x, v, y, b" +
          limit,
        lens,
      };
    }
  }
}
