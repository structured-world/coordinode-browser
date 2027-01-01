import { displayProperty, type Item, type Row } from "./graph";

export type Lens =
  | { mode: "stored" }
  | { mode: "reference"; label: string; field: string; target: string }
  | { mode: "through"; incoming: string; outgoing: string; field: string };

export function projectScene(items: Item[], lens: Lens, rows: Row[]): Item[] {
  if (lens.mode === "stored") return items;
  const nodes = items.filter((i) => !i.source);
  if (lens.mode === "reference") {
    const targets = new Set(
      nodes.filter((n) => n.kind === lens.target).map((n) => n.id),
    );
    const links: Item[] = [];
    for (const n of nodes) {
      const target = n.props[lens.field];
      if (n.kind !== lens.label || !target || !targets.has(target)) continue;
      links.push({
        id: JSON.stringify(["reference", n.id, lens.field, target]),
        source: n.id,
        target,
        kind: lens.field,
        caption: lens.field,
        props: { field: lens.field },
        via: n.id,
      });
    }
    return [...items, ...links];
  }
  // Only the middle variable of a returned pattern identifies a link record.
  const records = new Set(rows.map((row) => row.fields.v));
  // Fold only unambiguous records. Never discard an additional incident edge.
  const incident = new Map<string, Item[]>();
  for (const e of items) {
    if (!e.source) continue;
    for (const id of [e.source, e.target!]) {
      const list = incident.get(id);
      if (list) list.push(e);
      else incident.set(id, [e]);
    }
  }
  const folded: Item[] = [];
  const remove = new Set<string>();
  const ends = new Set<string>();
  for (const n of nodes) {
    if (!records.has(n.id)) continue;
    const pair = incident.get(n.id);
    if (pair?.length !== 2 || ends.has(n.id)) continue;
    const a = pair.find((e) => e.target === n.id && e.kind === lens.incoming);
    const b = pair.find((e) => e.source === n.id && e.kind === lens.outgoing);
    if (!a || !b || a === b || remove.has(a.source!) || remove.has(b.target!))
      continue;
    const kind =
      n.nodeType && (!lens.field || lens.field === n.nodeType.property)
        ? n.nodeType.name
        : lens.field && Object.hasOwn(n.props, lens.field)
          ? lens.field + " " + n.props[lens.field]
          : n.caption;
    ends.add(a.source!);
    ends.add(b.target!);
    remove.add(n.id);
    remove.add(a.id);
    remove.add(b.id);
    folded.push({
      id: "via:" + n.id,
      via: n.id,
      kind,
      caption: kind,
      ...(n.nodeType && { nodeType: n.nodeType }),
      props: n.props,
      source: a.source!,
      target: b.target!,
    });
  }
  return [...items.filter((i) => !remove.has(i.id)), ...folded];
}

export type Point = {
  id: string;
  x: number;
  y: number;
  z: number;
  color: string;
  fixed: boolean;
};
export type Group = {
  id: string;
  x: number;
  y: number;
  z: number;
  members: Point[];
  colors: Map<string, number>;
  internal: number;
};
export type Arc = { source: string; target: string; edges: Item[] };

// The spatial index uses screen pixels, independent of graph units and device pixel ratio.
// Each seed stays fixed during a pass to prevent chaining an entire row into one group.
export function aggregate(points: Point[], edges: Item[], radius: number) {
  const cells = new Map<number, Map<number, Group[]>>();
  const owners = new Map<string, Group>();
  const groups: Group[] = [];
  for (const p of points) {
    const eligible = radius > 0 && !p.fixed;
    let group: Group | undefined;
    const x = eligible ? Math.floor(p.x / radius) : 0;
    const y = eligible ? Math.floor(p.y / radius) : 0;
    if (eligible) {
      let best = radius * radius;
      for (let dx = -1; dx <= 1; dx++) {
        const column = cells.get(x + dx);
        if (!column) continue;
        for (let dy = -1; dy <= 1; dy++) {
          const bucket = column.get(y + dy);
          if (!bucket) continue;
          for (const candidate of bucket) {
            const seed = candidate.members[0]!;
            const d = (p.x - seed.x) ** 2 + (p.y - seed.y) ** 2;
            if (d < best) {
              best = d;
              group = candidate;
            }
          }
        }
      }
    }
    if (!group) {
      group = {
        id: p.id,
        x: 0,
        y: 0,
        z: 0,
        members: [],
        colors: new Map(),
        internal: 0,
      };
      groups.push(group);
      if (eligible) {
        let column = cells.get(x);
        if (!column) cells.set(x, (column = new Map()));
        const bucket = column.get(y);
        if (bucket) bucket.push(group);
        else column.set(y, [group]);
      }
    }
    owners.set(p.id, group);
    group.members.push(p);
    group.colors.set(p.color, (group.colors.get(p.color) ?? 0) + 1);
    group.x += p.x;
    group.y += p.y;
    group.z += p.z;
  }
  for (const g of groups) {
    const size = g.members.length;
    if (size > 1) {
      g.id = "group:" + g.id;
      g.x /= size;
      g.y /= size;
      g.z /= size;
    }
  }
  const bundles = new Map<Group, Map<Group, Arc>>();
  const arcs: Arc[] = [];
  for (const e of edges) {
    if (!e.source) continue;
    const a = owners.get(e.source),
      b = owners.get(e.target!);
    if (!a || !b) continue;
    if (a.members.length === 1 && b.members.length === 1) {
      arcs.push({ source: a.id, target: b.id, edges: [e] });
    } else if (a === b) a.internal++;
    else {
      let outgoing = bundles.get(a);
      if (!outgoing) bundles.set(a, (outgoing = new Map()));
      const arc = outgoing.get(b);
      if (arc) arc.edges.push(e);
      else {
        const bundle = { source: a.id, target: b.id, edges: [e] };
        outgoing.set(b, bundle);
        arcs.push(bundle);
      }
    }
  }
  return { groups, arcs };
}

export function statements(items: Item[]) {
  const rows: {
    subject: string;
    predicate: string;
    object: string;
    link?: string;
    edge?: string;
  }[] = [];
  for (const i of items) {
    if (i.source)
      rows.push({
        subject: i.source,
        predicate: i.kind,
        object: i.target!,
        link: i.target!,
        edge: i.id,
      });
    for (const key of Object.keys(i.props))
      rows.push({
        subject: i.id,
        predicate: key,
        object: displayProperty(i, key),
      });
  }
  return rows;
}
