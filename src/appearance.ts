import type { Item } from "./graph";

export const colors = [
  "#087c72",
  "#4267bd",
  "#bd5332",
  "#7b50bc",
  "#aa396c",
  "#97700d",
  "#435c71",
  "#16798e",
];
export type Appearance = { caption: string; color: string; size: number };
export function typeKey(item: Item) {
  return (item.source ? "edge:" : "node:") + item.kind;
}
export function groups(items: Item[]) {
  const types = new Map<
    string,
    {
      key: string;
      kind: string;
      edge: boolean;
      fields: Set<string>;
      count: number;
    }
  >();
  for (const item of items) {
    const key = typeKey(item);
    let group = types.get(key);
    if (!group) {
      group = {
        key,
        kind: item.kind,
        edge: !!item.source,
        fields: new Set(),
        count: 0,
      };
      types.set(key, group);
    }
    group.count++;
    for (const k of Object.keys(item.props)) group.fields.add(k);
  }
  return [...types.values()].sort((a, b) => Number(a.edge) - Number(b.edge));
}
export function caption(item: Item, mode: string) {
  if (mode === "hidden") return "";
  if (mode === "type") return item.kind;
  if (mode === "id") return item.id;
  if (mode.startsWith("field:")) {
    const key = mode.slice(6);
    if (Object.hasOwn(item.props, key)) return item.props[key]!;
  }
  return item.caption;
}
