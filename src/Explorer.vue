<script setup lang="ts">
import {
  QBtn,
  QIcon,
  QSpinner,
  QMenu,
  ClosePopup as vClosePopup,
  exportFile,
} from "quasar";
import StyleBar from "./StyleBar.vue";
import { saveSvg } from "./export";
import { csv } from "./csv";
import {
  groups,
  caption,
  colors,
  typeKey,
  type Appearance,
} from "./appearance";
import {
  computed,
  reactive,
  onMounted,
  onBeforeUnmount,
  ref,
  watch,
  nextTick,
  defineAsyncComponent,
} from "vue";
import cytoscape from "cytoscape";
import { useExplorer } from "./session";
import {
  links,
  nodes,
  displayKind,
  displayProperty,
  project,
  tableRows,
  type Row,
  type Item,
  type Execute,
  type Explain,
  type Direction,
  neighbors,
  shortestPath,
} from "./graph";
import type { Editor } from "./properties";
import PropertyEditor from "./PropertyEditor.vue";
import SchemaExplorer from "./SchemaExplorer.vue";
import CypherEditor from "./CypherEditor.vue";
import PlanView from "./PlanView.vue";
import MutationDialog from "./MutationDialog.vue";
import { projectScene, statements, type Lens } from "./scene";
import { cluster, unpack } from "./centroids";
import PatternBuilder from "./PatternBuilder.vue";
import type { Pattern } from "./pattern";
const SpatialView = defineAsyncComponent(() => import("./SpatialView.vue"));
const spatial = ref<InstanceType<typeof SpatialView>>();
const dimension = ref<"2D" | "3D">("2D");
const radius = ref(42);
const clustered = ref(0);
const builder = ref(false);
const patternForm = ref<Pattern>({
  mode: "links",
  start: "",
  end: "",
  first: "",
  second: "",
  via: "",
  field: "",
  property: "",
  condition: "present",
  value: "",
  limit: 25,
  direction: "out",
});
const prepared = ref<{ query: string; lens: Lens }>();
const lens = ref<Lens>({ mode: "stored" });
const logical = ref(true);
function applyPattern(form: Pattern, query: string, rule: Lens, run: boolean) {
  patternForm.value = form;
  prepared.value = { query, lens: rule };
  store.query = query;
  builder.value = false;
  if (run) submit();
}
function submit() {
  if (store.busy) return;
  lens.value =
    prepared.value?.query === store.query
      ? prepared.value.lens
      : { mode: "stored" };
  logical.value = true;
  void store.run(props.execute, props.explain);
}
function sample(query: string) {
  store.query = query;
  submit();
}
const mutation = ref<"create" | "edge" | "connect">();
function mutated(row: Row) {
  if (mutation.value === "create") {
    lens.value = { mode: "stored" };
    store.clear();
    store.rows = [row];
    store.items = project([row]);
    store.selected = store.items[0]!.id;
  } else {
    if (mutation.value === "connect") {
      logical.value = false;
      store.selected = project([row]).find((i) => i.source)?.id ?? "";
    }
    saved(row);
  }
  mutation.value = undefined;
  if (store.committed) void refresh();
  store.committed = true;
}
import { withObserved, type LoadSchema, type Schema } from "./schema";
const props = defineProps<{
  execute: Execute;
  explain?: Explain;
  workspace?: string;
  source: string;
  editor?: Editor;
  schema?: LoadSchema;
}>();
const editing = ref(false);
function saved(row: Row) {
  store.items = project([row], store.items);
  store.error = "";
  editing.value = false;
}
const store = useExplorer();
const items = computed(() =>
  logical.value
    ? projectScene(store.items, lens.value, store.rows)
    : store.items,
);
const vertices = computed(() => items.value.filter((i) => !i.source));
const colorField = ref("");
const facet = ref<string>();
const focus = ref("");
const trail = ref<string[]>([]);
const step = ref(-1);
const nodeFields = computed(() =>
  [...new Set(vertices.value.flatMap((n) => Object.keys(n.props)))].sort(),
);
const hasColorField = computed(
  () => !!colorField.value && nodeFields.value.includes(colorField.value),
);
function category(i: Item) {
  if (!colorField.value) return displayKind(i);
  return Object.hasOwn(i.props, colorField.value)
    ? displayProperty(i, colorField.value)
    : undefined;
}
const facets = computed(() => {
  const counts = new Map<string, number>();
  const typeColors = new Map<string, string>();
  for (const n of vertices.value) {
    const key = category(n);
    if (key === undefined) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (n.nodeType?.property === colorField.value)
      typeColors.set(key, styles.get(typeKey(n))!.color);
  }
  return new Map(
    [...counts]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, count], i) => [
        k,
        { count, color: typeColors.get(k) ?? colors[i % colors.length]! },
      ]),
  );
});
watch(colorField, () => {
  facet.value = undefined;
});
const neighborsInView = computed(() =>
  items.value.filter(
    (e) =>
      e.source && (e.source === store.selected || e.target === store.selected),
  ),
);
const neighborhood = computed(() => {
  const ids = new Set([focus.value]);
  if (focus.value)
    for (const e of items.value)
      if (e.source && (e.source === focus.value || e.target === focus.value)) {
        ids.add(e.source);
        ids.add(e.target!);
        ids.add(e.id);
      }
  return ids;
});
const registry = computed(() => new Map(items.value.map((i) => [i.id, i])));
const shown = computed(() => {
  const ids = new Set(vertices.value.filter(visible).map((v) => v.id));
  for (const e of items.value)
    if (e.source && visible(e) && ids.has(e.source) && ids.has(e.target!))
      ids.add(e.id);
  return ids;
});
const visibleItems = computed(() =>
  items.value.filter((i) => shown.value.has(i.id)),
);
const graphCounts = computed(() => {
  const total = vertices.value.length;
  const edges = items.value.length - total;
  const filtered = visibleItems.value.length !== items.value.length;
  const nodes = filtered
    ? visibleItems.value.filter((i) => !i.source).length
    : total;
  const count = (n: number, all: number, noun: string) =>
    (filtered ? n + " of " : "") + all + " " + noun + (all === 1 ? "" : "s");
  return (
    count(nodes, total, "node") +
    " · " +
    count(visibleItems.value.length - nodes, edges, "edge")
  );
});
const findText = ref("");
const rowFilter = ref("");
const sortBy = ref<{ field: string; descending: boolean }>();
const collation = new Intl.Collator(undefined, { numeric: true });
function sortColumn(field: string) {
  if (sortBy.value?.field !== field)
    sortBy.value = { field, descending: false };
  else if (!sortBy.value.descending) sortBy.value.descending = true;
  else sortBy.value = undefined;
}
const shownRows = computed(() => {
  const q = rowFilter.value.toLowerCase(),
    sort = sortBy.value;
  const filtered = table.value.filter(
    (row) => !q || Object.values(row).some((v) => v.toLowerCase().includes(q)),
  );
  if (!sort) return filtered;
  const { field, descending } = sort;
  return filtered.sort((a, b) => {
    const av = a[field],
      bv = b[field];
    if (av === undefined || bv === undefined)
      return Number(bv !== undefined) - Number(av !== undefined);
    return (descending ? -1 : 1) * collation.compare(av, bv);
  });
});
function rowNode(row: Record<string, string>, column: string) {
  return !!row[column + ".__label__"] && registry.value.has(row[column]!);
}
const facts = computed(() => statements(visibleItems.value));
const itemTitle = (id: string) => title(registry.value.get(id)!);
const results = computed(() =>
  facts.value.filter(
    (f) =>
      !findText.value ||
      [
        itemTitle(f.subject),
        f.predicate,
        f.link ? itemTitle(f.link) : f.object,
      ].some((s) => s.toLowerCase().includes(findText.value.toLowerCase())),
  ),
);
function inspect(id: string) {
  store.view = "graph";
  choose(id);
}
function showPhysical(id: string) {
  logical.value = false;
  choose(id);
}
function clearFilters() {
  hidden.clear();
  muted.clear();
  facet.value = undefined;
  focus.value = "";
}
watch(logical, () => {
  clearFilters();
  trail.value = [];
  step.value = -1;
  if (!registry.value.has(store.selected)) store.selected = "";
});
const favorites = ref<string[]>([]);
const storage = (key: string) =>
  "coordinode-browser/" + props.workspace + "/" + key;
const notice = ref("");
const muted = reactive(new Set<string>());
const hidden = reactive(new Set<string>());
const pinned = reactive(new Map<string, cytoscape.Position>());
const savedPositions = new Map<string, cytoscape.Position>();
function toggleFavorite() {
  const q = store.query;
  const next = favorites.value.includes(q)
    ? favorites.value.filter((s) => s !== q)
    : [q, ...favorites.value];
  try {
    if (props.workspace)
      localStorage.setItem(storage("favorites"), JSON.stringify(next));
    favorites.value = next;
  } catch {
    store.error = "Cannot store favorites in this browser";
  }
}
function saveLayout() {
  try {
    const positions = vertices.value.map(
      (n) => [n.id, { ...cy.getElementById(n.id).position() }] as const,
    );
    localStorage.setItem(
      storage("view"),
      JSON.stringify({
        layout: layoutName.value,
        colorField: colorField.value,
        radius: radius.value,
        positions,
        pins: [...pinned.keys()],
        styles: [...styles],
      }),
    );
    savedPositions.clear();
    for (const [id, p] of positions) savedPositions.set(id, p);
    notice.value = "Layout saved";
  } catch {
    store.error = "Cannot store this layout in the browser";
  }
}
function restore() {
  if (!props.workspace) return;
  try {
    const list = localStorage.getItem(storage("favorites"));
    if (list) favorites.value = JSON.parse(list);
    const view = localStorage.getItem(storage("view"));
    if (!view) return;
    const {
      layout,
      positions,
      pins,
      styles: settings,
      colorField: field,
      radius: distance,
    } = JSON.parse(view);
    if (typeof field === "string") colorField.value = field;
    if ([0, 24, 42, 68, 100].includes(distance)) radius.value = distance;
    layoutName.value = layout;
    for (const [key, style] of settings) styles.set(key, style);
    for (const [id, p] of positions) savedPositions.set(id, p);
    for (const id of pins)
      if (savedPositions.has(id)) pinned.set(id, savedPositions.get(id)!);
  } catch {
    store.error = "Cannot restore saved preferences";
  }
}
function pin(id: string) {
  const node = cy.getElementById(id);
  if (pinned.delete(id)) node.unlock();
  else {
    pinned.set(id, { ...node.position() });
    node.lock();
  }
  node.toggleClass("pinned", pinned.has(id));
}
function toggleType(key: string) {
  if (!muted.delete(key)) muted.add(key);
  choose("");
}
function visible(item: Item) {
  return (
    !hidden.has(item.id) &&
    !muted.has(typeKey(item)) &&
    (!focus.value || neighborhood.value.has(item.id)) &&
    (item.source !== undefined ||
      facet.value === undefined ||
      category(item) === facet.value)
  );
}
let pendingFrame = 0;
function regroup() {
  if (pendingFrame || !cy) return;
  pendingFrame = requestAnimationFrame(() => {
    pendingFrame = 0;
    if (dimension.value === "3D" || store.view !== "graph") return;
    clustered.value = cluster(cy, items.value, shown.value, radius.value);
  });
}
function applyVisibility() {
  cy.batch(() => {
    for (const item of items.value)
      cy.getElementById(item.id).toggleClass(
        "concealed",
        !shown.value.has(item.id),
      );
    cy.elements().removeClass("route");
    for (const id of store.pathIds) cy.getElementById(id).addClass("route");
  });
  regroup();
}
watch([shown, radius, pinned, () => store.pathIds], () => {
  if (cy) applyVisibility();
});
watch(
  () => store.busy,
  (busy) => {
    if (busy && !store.items.length) {
      clearFilters();
      trail.value = [];
      step.value = -1;
      findText.value = "";
      rowFilter.value = "";
      sortBy.value = undefined;
      notice.value = "";
    }
  },
);
watch(
  () => store.committed,
  (yes) => {
    if (yes) void refresh();
  },
);
const filter = ref("");
watch(
  () => store.busy,
  (busy) => {
    if (busy && !store.items.length) filter.value = "";
  },
);
const layoutName = ref<"auto" | "grid" | "breadthfirst" | "circle" | "cose">(
  "auto",
);
const types = computed(() => groups(items.value));
const styles = reactive(new Map<string, Appearance>());
const originals = new Map<string, Appearance>();
function reset(key: string) {
  styles.set(key, { ...originals.get(key)! });
}
watch(
  types,
  (list) => {
    // Keep distinct colors even when labels first appeared in separate queries.
    const nodeColors = new Map<string, number>();
    const linkColors = new Map<string, number>();
    for (const [key, style] of styles) {
      const usage = key.startsWith("edge:") ? linkColors : nodeColors;
      usage.set(style.color, (usage.get(style.color) ?? 0) + 1);
    }
    for (const group of list) {
      if (!originals.has(group.key)) {
        let color = "#435c71";
        if (!group.edge || group.derived) {
          const usage = group.edge ? linkColors : nodeColors;
          color = colors.reduce((a, b) =>
            (usage.get(a) ?? 0) <= (usage.get(b) ?? 0) ? a : b,
          );
          if (!styles.has(group.key))
            usage.set(color, (usage.get(color) ?? 0) + 1);
        }
        originals.set(group.key, {
          caption: "auto",
          size: group.edge ? 2 : 42,
          color,
        });
        if (!styles.has(group.key)) reset(group.key);
      }
    }
  },
  { flush: "sync", immediate: true },
);
const styleFor = (i: Item) => {
  const style = styles.get(typeKey(i))!;
  if (i.source || !hasColorField.value) return style;
  const key = category(i);
  return {
    ...style,
    color: key === undefined ? "#75868f" : facets.value.get(key)!.color,
  };
};
const title = (i: Item) => caption(i, styleFor(i).caption) || i.caption;
const indexItems = computed(() => {
  const needle = filter.value.trim().toLowerCase();
  return visibleItems.value.filter(
    (i) =>
      !needle ||
      [i.id, i.kind, displayKind(i), i.caption, ...Object.values(i.props)].some(
        (s) => s.toLowerCase().includes(needle),
      ),
  );
});
function download() {
  const graph = store.view === "graph";
  if (graph && dimension.value === "3D") {
    void downloadSpatial("png");
    return;
  }
  const result = graph
    ? exportFile(
        "graph.png",
        cy.png({
          full: true,
          bg: "#ffffff",
          output: "blob",
          maxWidth: 4096,
          maxHeight: 4096,
        }),
      )
    : exportFile(
        "rows.json",
        JSON.stringify(store.rows, null, 2),
        "application/json",
      );
  if (result !== true) store.error = "Download failed";
}
async function downloadSpatial(format: "png" | "svg") {
  try {
    const data = await spatial.value?.snapshot(format);
    if (!data || exportFile("graph-3d." + format, data) !== true)
      throw Error("Download failed");
  } catch (e) {
    store.error = String(e);
  }
}
function alternateExport() {
  try {
    if (store.view === "graph" && dimension.value === "3D") {
      void downloadSpatial("svg");
      return;
    }
    const result =
      store.view === "graph"
        ? saveSvg(cy)
        : exportFile(
            "rows.csv",
            csv(columns.value, shownRows.value),
            "text/csv;charset=utf-8",
          );
    if (result !== true) store.error = "Download failed";
  } catch (e) {
    store.error = String(e);
  }
}
const showSchema = ref(!matchMedia("(max-width: 700px)").matches);
const focusGraph = ref(false);
const catalog = ref<Schema>({ labels: [], relationships: [] });
const schemaError = ref("");
const loading = ref(false);
const live = computed(() => withObserved(catalog.value, store.items));
let request: AbortController | undefined;
async function refresh() {
  if (!props.schema) return;
  request?.abort();
  const { signal } = (request = new AbortController());
  loading.value = true;
  schemaError.value = "";
  try {
    const result = await props.schema(signal);
    if (signal.aborted) return;
    catalog.value = result;
    async function count(entries: Schema["labels"], statement: string) {
      if (!entries.some((e) => e.count === undefined)) return;
      const { rows } = await props.execute(statement, signal);
      if (signal.aborted) return;
      const counts = new Map(
        rows.map(({ fields }) => [fields.kind, BigInt(fields.total!)]),
      );
      for (const entry of entries) entry.count = counts.get(entry.name) ?? 0n;
    }
    await count(
      catalog.value.relationships,
      "MATCH ()-[r]->() RETURN type(r) AS kind, count(*) AS total",
    );
    await count(
      catalog.value.labels,
      "MATCH (n) UNWIND labels(n) AS kind RETURN kind, count(*) AS total",
    );
  } catch (e) {
    if (!signal.aborted)
      schemaError.value = e instanceof Error ? e.message : String(e);
  } finally {
    if (!signal.aborted) loading.value = false;
  }
}
watch(
  () => props.schema,
  (_, __, cleanup) => {
    catalog.value = { labels: [], relationships: [] };
    const timer = setTimeout(refresh, 250);
    cleanup(() => {
      clearTimeout(timer);
      request?.abort();
    });
  },
  { immediate: true },
);
const canvas = ref<HTMLElement>();
let cy: cytoscape.Core;
let observer: ResizeObserver;
const selected = computed(() => registry.value.get(store.selected));
const table = computed(() => tableRows(store.rows));
const columns = computed(() => [
  ...new Set(table.value.flatMap((r) => Object.keys(r))),
]);
function fit() {
  if (dimension.value === "3D") {
    spatial.value?.fit();
    return;
  }
  unpack(cy);
  if (!cy.nodes(":visible").length) return;
  cy.resize().fit(cy.elements(":visible"), 55);
  if (cy.zoom() > 1.4)
    cy.zoom({
      level: 1.4,
      renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 },
    });
  regroup();
}
function layout() {
  if (dimension.value === "3D") {
    spatial.value?.layout();
    return;
  }
  unpack(cy);
  const count = cy.nodes(":visible").length;
  if (!count) return;
  cy.resize();
  const circle =
    layoutName.value === "circle" ||
    (layoutName.value === "auto" && count <= 6 && cy.edges().length > 0);
  // Give automatic layouts room for horizontal captions on wide canvases.
  const aspect = cy.width() / Math.max(1, cy.height());
  const height = 150 * Math.sqrt(count / aspect);
  const bounds =
    layoutName.value === "auto" &&
    !circle &&
    cy.edges().length &&
    !pinned.size &&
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
        layoutName.value === "auto"
          ? cy.edges().length
            ? count <= 6
              ? "circle"
              : "cose"
            : "grid"
          : layoutName.value,
      animate: false,
      fit: false,
      randomize: true,
      componentSpacing: 65,
      nodeDimensionsIncludeLabels: true,
      idealEdgeLength: () => 160,
      nodeRepulsion: () => 15000,
    })
    .run();
  fit();
}
function zoom(factor: number) {
  if (dimension.value === "3D") {
    spatial.value?.zoom(factor);
    return;
  }
  cy.zoom({
    level: cy.zoom() * factor,
    renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 },
  });
}
function choose(id: string, record = true) {
  if (id && record && trail.value[step.value] !== id) {
    trail.value = [...trail.value.slice(0, step.value + 1), id].slice(-50);
    step.value = trail.value.length - 1;
  }
  if (store.selected !== id) editing.value = false;
  store.selected = id;
  cy.elements().unselect();
  cy.getElementById(id).select();
  regroup();
}
function travel(by: number) {
  step.value += by;
  const id = trail.value[step.value]!;
  if (!shown.value.has(id)) clearFilters();
  choose(id, false);
}
watch(items, () => {
  trail.value = trail.value.filter((id) => registry.value.has(id));
  step.value = Math.min(step.value, trail.value.length - 1);
  if (focus.value && !registry.value.has(focus.value)) focus.value = "";
});
const direction = ref<Direction>("both");
const edgeType = ref("");
const destination = ref("");
function expand(id: string, path = false) {
  if (store.busy) return;
  if (path && lens.value.mode !== "stored") logical.value = false;
  if (focus.value || facet.value !== undefined) clearFilters();
  choose(id);
  void store.run(props.execute, props.explain, {
    root: id,
    path,
    query: path
      ? shortestPath(id, destination.value, direction.value, edgeType.value)
      : neighbors(id, direction.value, edgeType.value),
  });
}
const font = "system-ui, sans-serif";
const measure = document.createElement("canvas").getContext("2d")!;
measure.font = "600 13px " + font;
function appearance(item: Item) {
  const { caption: mode, color, size } = styleFor(item);
  const raw = caption(item, mode);
  let text = raw.slice(0, 64).replace(/\s+/g, " ");
  const chars = Array.from(text);
  const max = item.source ? 118 : 190;
  while (chars.length && measure.measureText(text).width > max) {
    chars.pop();
    text = chars.join("") + "…";
  }
  return {
    color,
    size,
    text,
    virtual: !!item.via,
  };
}
function paint() {
  cy.batch(() => {
    for (const item of items.value)
      cy.getElementById(item.id).data(appearance(item));
  });
  spatial.value?.invalidate();
  regroup();
}
watch([styles, colorField], () => {
  if (cy) paint();
});
function draw() {
  if (dimension.value === "3D") return;
  unpack(cy);
  const same =
    cy.elements().length === items.value.length &&
    items.value.every((i) => cy.getElementById(i.id).length);
  if (same) {
    paint();
    choose(store.selected);
    applyVisibility();
    return;
  }
  cy.elements().remove();
  cy.add(
    items.value.map((item) => ({ data: { ...item, ...appearance(item) } })),
  );
  applyVisibility();
  for (const [id, p] of pinned) {
    const node = cy.getElementById(id);
    if (node.length) node.position(p).lock().addClass("pinned");
  }
  choose(store.selected);
  if (
    vertices.value.length &&
    vertices.value.every((n) => savedPositions.has(n.id))
  ) {
    cy.nodes().positions((n) => savedPositions.get(n.id())!);
    fit();
  } else layout();
}
onMounted(() => {
  restore();
  cy = cytoscape({
    container: canvas.value!,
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
  cy.on("tap", (e) => {
    if (e.target === cy) {
      choose("");
      return;
    }
    if (e.target.hasClass("aggregate")) {
      const members = e.target.data("members") as string[] | undefined;
      if (members) {
        const ids = new Set(members);
        const group = cy.nodes().filter((n) => ids.has(n.id()));
        unpack(cy);
        cy.fit(group, 70);
        regroup();
      } else zoom(1.8);
      return;
    }
    choose(e.target.id());
  });
  cy.on("dbltap", "node", (e) => {
    if (!e.target.hasClass("aggregate")) expand(e.target.id());
  });
  cy.on("zoom dragfree", regroup);
  observer = new ResizeObserver(() => {
    if (canvas.value?.clientWidth) fit();
  });
  observer.observe(canvas.value!);
});
watch(dimension, async () => {
  clustered.value = 0;
  await nextTick();
  if (dimension.value === "2D") {
    draw();
    fit();
  }
});
watch(items, async () => {
  await nextTick();
  if (store.view === "graph") draw();
});
watch(
  () => store.view,
  async () => {
    await nextTick();
    if (store.view === "graph") {
      draw();
      fit();
    }
  },
);
onBeforeUnmount(() => {
  cancelAnimationFrame(pendingFrame);
  observer.disconnect();
  cy.destroy();
  store.clear();
  store.history = [];
  store.query = nodes;
});
</script>
<template>
  <section
    class="cn-browser"
    :class="{ 'focus-graph': focusGraph && store.view === 'graph' }"
  >
    <header>
      <q-icon name="hub" size="24px" /> <strong>Graph browser</strong
      ><span>{{ source }}</span
      ><slot />
      <q-btn
        flat
        no-caps
        dense
        icon="polyline"
        label="Build query"
        :disable="store.busy"
        @click="builder = true"
      />
      <q-btn
        v-if="editor"
        flat
        no-caps
        dense
        icon="add"
        label="New node"
        :disable="store.busy"
        @click="mutation = 'create'"
      />
    </header>
    <PatternBuilder
      v-if="builder"
      :initial="patternForm"
      :schema="live"
      @close="builder = false"
      @apply="applyPattern"
    />
    <MutationDialog
      v-if="mutation"
      :execute="execute"
      :schema="live"
      :edge="mutation === 'edge' ? selected! : null"
      :start="mutation === 'connect' ? selected : undefined"
      :vertices="vertices"
      @close="mutation = undefined"
      @saved="mutated"
    />
    <div class="cn-query">
      <div class="presets">
        <button @click="store.query = nodes">
          <q-icon name="scatter_plot" /><span>Nodes</span></button
        ><button @click="store.query = links">
          <q-icon name="share" /><span>Relationships</span>
        </button>
      </div>
      <CypherEditor v-model="store.query" :schema="live" @run="submit" />
      <div class="actions">
        <q-btn
          unelevated
          no-caps
          icon="play_arrow"
          label="Run"
          title="Run statement (Ctrl or Cmd + Enter)"
          :disable="!store.query.trim()"
          :loading="store.busy"
          @click="submit"
        />
        <button
          :disabled="!store.history.length && !favorites.length"
          aria-label="Query history"
        >
          <q-icon name="history" />History
          <q-menu class="cn-history"
            ><template v-if="favorites.length"
              ><strong>Favorites</strong>
              <button
                v-for="q in favorites"
                class="favorite"
                :key="q"
                v-close-popup
                @click="store.query = q"
              >
                {{ q }}
              </button></template
            >
            <strong>Recent queries</strong>
            <button
              v-for="q in store.history"
              :key="q"
              v-close-popup
              @click="store.query = q"
            >
              {{ q }}
            </button>
          </q-menu>
        </button>
      </div>
      <div class="utilities">
        <q-btn
          dense
          flat
          icon="star"
          :aria-pressed="favorites.includes(store.query)"
          :aria-label="
            favorites.includes(store.query) ? 'Remove favorite' : 'Add favorite'
          "
          :disable="!store.query.trim()"
          title="Toggle favorite"
          @click="toggleFavorite"
        />
        <q-btn
          dense
          flat
          icon="schema"
          aria-label="Plan options"
          title="EXPLAIN or PROFILE"
          v-if="explain"
          ><q-menu class="cn-history"
            ><strong>Prepare query</strong
            ><button
              v-for="prefix in ['EXPLAIN', 'PROFILE']"
              :key="prefix"
              v-close-popup
              @click="
                store.query =
                  prefix +
                  ' ' +
                  store.query.replace(/^\s*(EXPLAIN|PROFILE)\b\s*/i, '')
              "
            >
              {{ prefix }} ·
              {{
                prefix === "PROFILE"
                  ? "Execute on Run, including writes"
                  : "Plan without execution"
              }}
            </button></q-menu
          ></q-btn
        >
      </div>
    </div>
    <div v-if="store.error" role="alert">{{ store.error }}</div>
    <div class="cn-tabs">
      <q-btn
        v-if="schema"
        dense
        flat
        icon="account_tree"
        aria-label="Toggle schema"
        :aria-expanded="showSchema"
        @click="showSchema = !showSchema"
      />
      <button
        v-for="tab in store.plan
          ? ['graph', 'facts', 'table', 'plan']
          : ['graph', 'facts', 'table']"
        :key="tab"
        :aria-pressed="store.view === tab"
        @click="store.view = tab"
      >
        {{ tab }}
      </button>
      <span>{{ graphCounts }}</span>
      <span class="group-info" v-if="clustered && store.view === 'graph'"
        >{{ clustered }} {{ clustered === 1 ? "cluster" : "clusters" }}</span
      >
      <strong v-if="store.committed" class="commit"
        ><q-icon name="check_circle" /><span>Write committed</span></strong
      >
      <span v-if="store.committed && store.rows.length"
        >Statement output may include deleted data</span
      >
      <span v-if="store.ms !== undefined" class="metrics"
        >{{ store.rows.length }}
        {{ store.rows.length === 1 ? "row" : "rows" }} · {{ store.ms }} ms</span
      >
      <a
        v-if="
          store.view === 'graph'
            ? store.items.length
            : store.rows.length && store.view !== 'facts'
        "
        href="#"
        class="export"
        @click.prevent="download"
        ><q-icon name="file_download" />Export
        {{ store.view === "graph" ? "PNG" : "JSON" }}</a
      >
      <a
        v-if="
          store.view === 'graph'
            ? store.items.length
            : store.rows.length && store.view !== 'facts'
        "
        href="#"
        class="export-alt"
        @click.prevent="alternateExport"
        >{{ store.view === "graph" ? "SVG" : "CSV" }}</a
      >
    </div>
    <div class="cn-work">
      <SchemaExplorer
        v-if="schema"
        :execute="execute"
        v-show="showSchema"
        :schema="live"
        :loading="loading"
        :error="schemaError"
        @refresh="refresh"
        @query="store.query = $event"
      />
      <div v-show="store.view === 'graph'" class="cn-stage">
        <div class="view-controls" v-if="items.length">
          <div class="seg">
            <button
              v-for="d in ['2D', '3D'] as const"
              :key="d"
              :aria-pressed="dimension === d"
              @click="dimension = d"
            >
              {{ d }}
            </button>
          </div>
          <select
            aria-label="Group close nodes"
            title="Screen distance for grouping"
            v-model="radius"
          >
            <option :value="0">No clusters</option>
            <option :value="24">Tight · 24 px</option>
            <option :value="42">Auto clusters</option>
            <option :value="68">Wide · 68 px</option>
            <option :value="100">Wide · 100 px</option>
          </select>
          <select v-model="colorField" aria-label="Color by">
            <option value="">Color by label</option>
            <option v-for="field in nodeFields" :key="field" :value="field">
              Color · {{ field }}
            </option>
          </select>
          <button
            v-if="lens.mode !== 'stored'"
            class="toggle"
            @click="logical = !logical"
          >
            {{ logical ? "Show stored graph" : "Show derived links" }}
          </button>
        </div>
        <div v-if="colorField && facets.size" class="facets">
          <button
            v-for="[key, f] in facets"
            :key="key"
            :aria-pressed="facet === key"
            @click="
              facet = facet === key ? undefined : key;
              choose('');
            "
          >
            <i :style="{ background: f.color }" />{{ key }} · {{ f.count }}
          </button>
        </div>
        <StyleBar
          v-if="types.length"
          :types="types"
          :styles="styles"
          :muted="muted"
          @toggle="toggleType"
          @reset="reset"
        />
        <div class="viewport">
          <div
            ref="canvas"
            class="cn-canvas"
            :style="{ visibility: dimension === '3D' ? 'hidden' : 'visible' }"
          />
          <SpatialView
            v-if="dimension === '3D' && items.length"
            ref="spatial"
            :items="items"
            :selected="store.selected"
            :radius="radius"
            :shown="shown"
            :pinned="pinned"
            :style-of="appearance"
            :route="store.pathIds"
            @choose="choose"
            @expand="expand"
            @clusters="clustered = $event"
            @error="
              store.error = $event;
              dimension = '2D';
            "
          />
        </div>
        <div class="graph-actions">
          <q-btn
            v-if="store.expansions.length"
            dense
            flat
            no-caps
            icon="undo"
            label="Collapse"
            :disable="store.busy"
            @click="store.collapse()"
          />
          <q-btn
            v-if="hidden.size || muted.size || focus || facet !== undefined"
            dense
            flat
            no-caps
            icon="visibility"
            label="Show all"
            @click="
              clearFilters();
              fit();
            "
          />
          <q-btn
            v-if="store.items.length && workspace && dimension === '2D'"
            dense
            flat
            icon="save"
            aria-label="Save layout"
            title="Save layout and styles"
            @click="saveLayout"
          />
          <span v-if="notice" role="status">{{ notice }}</span>
          <span v-if="store.pathIds.length" role="status"
            >Shortest path · {{ (store.pathIds.length - 1) / 2 }} hops</span
          >
        </div>
        <div v-if="!store.items.length" class="cn-empty welcome">
          <q-spinner v-if="store.busy" /><template v-else>
            <svg
              width="180"
              height="86"
              aria-hidden="true"
              viewBox="0 0 180 86"
            >
              <path
                d="M25 51L85 30L123 68L157 20L85 30"
                fill="none"
                stroke="#90afbb"
                stroke-width="2"
              />
              <circle fill="#4267bd" cx="25" cy="51" r="11" />
              <circle fill="#00796e" cx="85" cy="30" r="21" />
              <circle fill="#c66136" cx="123" cy="68" r="12" />
              <circle fill="#4267bd" cx="157" cy="20" r="8" />
            </svg>
            <h2>
              {{
                store.ms === undefined
                  ? "Explore your graph"
                  : "No graph elements in this result"
              }}
            </h2>
            <p>Start with a sample or build a pattern from the schema.</p>
            <q-btn
              unelevated
              no-caps
              color="teal-8"
              label="Explore connections"
              @click="sample(links)"
            />
            <q-btn
              outline
              no-caps
              color="teal-8"
              label="Sample nodes"
              @click="sample(nodes)"
            />
          </template>
        </div>
        <div class="cn-tools">
          <select
            v-if="dimension === '2D'"
            aria-label="Graph layout"
            v-model="layoutName"
            @change="layout"
          >
            <option value="auto">Auto layout</option>
            <option value="cose">Force</option>
            <option value="breadthfirst">Hierarchy</option>
            <option value="circle">Circle</option>
            <option value="grid">Grid</option>
          </select>
          <q-btn
            v-for="tool in [
              { icon: 'add', label: 'Zoom in', action: () => zoom(1.3) },
              {
                icon: 'remove',
                label: 'Zoom out',
                action: () => zoom(1 / 1.3),
              },
              { icon: 'fit_screen', label: 'Fit graph', action: fit },
              { icon: 'device_hub', label: 'Rearrange', action: layout },
              {
                icon: focusGraph ? 'fullscreen_exit' : 'fullscreen',
                label: focusGraph ? 'Show panels' : 'Focus graph',
                action: () => (focusGraph = !focusGraph),
              },
            ]"
            :key="tool.icon"
            flat
            dense
            :icon="tool.icon"
            :aria-label="tool.label"
            :title="tool.label"
            @click="tool.action()"
          />
        </div>
      </div>
      <PlanView
        v-if="store.view === 'plan' && store.plan"
        :plan="store.plan"
        :rows="store.rows.length"
      />
      <div v-if="store.view === 'facts'" class="cn-table facts">
        <input
          type="search"
          v-model="findText"
          aria-label="Filter facts"
          placeholder="Find a subject, predicate or value"
        />
        <span>{{ results.length }} facts in view</span>
        <table>
          <thead>
            <tr>
              <th>Subject</th>
              <th>Predicate</th>
              <th>Object or value</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, i) in results" :key="i">
              <td>
                <button @click="inspect(row.subject)">
                  {{ itemTitle(row.subject) }}
                </button>
              </td>
              <td>
                <button v-if="row.edge" @click="inspect(row.edge)">
                  {{ row.predicate }} ↗</button
                ><template v-else>{{ row.predicate }}</template>
              </td>
              <td>
                <button v-if="row.link" @click="inspect(row.link)">
                  {{ itemTitle(row.link) }}</button><template v-else>{{
                  row.object
                }}</template>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-show="store.view === 'table'" class="cn-table">
        <div v-if="table.length" class="facts">
          <input
            v-model="rowFilter"
            type="search"
            aria-label="Filter rows"
            placeholder="Search result rows"
          />
          <span
            >{{ shownRows.length }} of {{ table.length }} rows · CSV follows the
            table</span
          >
        </div>
        <table v-if="table.length">
          <thead>
            <tr>
              <th
                v-for="col in columns"
                :key="col"
                :aria-sort="
                  sortBy?.field === col
                    ? sortBy.descending
                      ? 'descending'
                      : 'ascending'
                    : 'none'
                "
              >
                <button @click="sortColumn(col)">
                  {{ col
                  }}<q-icon
                    :name="
                      sortBy?.field === col
                        ? sortBy.descending
                          ? 'south'
                          : 'north'
                        : 'unfold_more'
                    "
                  />
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, i) in shownRows" :key="i">
              <td v-for="col in columns" :key="col">
                <button
                  v-if="rowNode(row, col)"
                  class="cell-link"
                  @click="
                    clearFilters();
                    inspect(row[col]!);
                  "
                >
                  {{ row[col] }} ↗</button
                ><template v-else>{{ row[col] }}</template>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else class="cn-empty">
          {{
            store.committed
              ? "Statement committed without result rows"
              : store.ms === undefined
                ? "No result yet"
                : "No rows returned"
          }}
        </div>
      </div>
      <aside v-if="store.view === 'graph'">
        <template v-if="selected">
          <div class="trail">
            <q-btn
              dense
              flat
              icon="arrow_back"
              aria-label="Previous selection"
              :disable="step <= 0"
              @click="travel(-1)"
            />
            <q-btn
              dense
              flat
              icon="arrow_forward"
              aria-label="Next selection"
              :disable="step >= trail.length - 1"
              @click="travel(1)"
            />
            <span>{{
              selected.via
                ? "Derived link"
                : selected.source
                  ? "Relationship"
                  : "Node"
            }}</span>
            <q-btn
              flat
              dense
              icon="close"
              aria-label="Close properties"
              style="float: right"
              @click="choose('')"
            />
          </div>
          <small :title="selected.kind">{{ displayKind(selected) }}</small>
          <h2>{{ title(selected) }}</h2>
          <code>{{
            selected.source
              ? selected.source + " → " + selected.target
              : selected.id
          }}</code>
          <div class="item-actions">
            <q-btn
              v-if="editor && selected.source && !selected.via"
              flat
              dense
              no-caps
              icon="edit"
              label="Edit relationship"
              @click="mutation = 'edge'"
            />
            <q-btn
              dense
              flat
              no-caps
              label="Inspect source record"
              v-if="selected.via"
              @click="showPhysical(selected.via)"
            />
            <q-btn
              dense
              flat
              no-caps
              icon="link"
              v-if="editor && !selected.source && vertices.length > 1"
              label="Connect"
              :disable="store.busy"
              @click="mutation = 'connect'"
            />
            <q-btn
              dense
              flat
              no-caps
              icon="filter_center_focus"
              v-if="!selected.source"
              :label="focus === selected.id ? 'Clear focus' : 'Isolate'"
              @click="
                focus = focus === selected.id ? '' : selected.id;
                nextTick(fit);
              "
            />
            <q-btn
              flat
              no-caps
              dense
              v-if="!selected.source"
              icon="push_pin"
              :label="pinned.has(selected.id) ? 'Unpin' : 'Pin'"
              @click="pin(selected.id)"
            />
            <q-btn
              flat
              no-caps
              dense
              icon="visibility_off"
              label="Hide"
              @click="
                hidden.add(selected.id);
                choose('');
              "
            />
          </div>
          <div v-if="selected.source" class="endpoints">
            <button
              v-for="(n, pos) in [selected.source, selected.target!]"
              :key="pos"
              @click="
                clearFilters();
                choose(n);
              "
            >
              <em>{{ pos === 0 ? "From" : "To" }}</em>
              {{ vertices.find((v) => v.id === n)?.caption }}
            </button>
          </div>
          <details
            class="neighbors"
            v-if="!selected.source && neighborsInView.length"
            open
          >
            <summary>Connections · {{ neighborsInView.length }}</summary>
            <button
              v-for="e in neighborsInView"
              :key="e.id"
              @click="
                clearFilters();
                choose(e.source === selected.id ? e.target! : e.source!);
              "
            >
              <span
                >{{ e.source === selected.id ? "→" : "←" }} {{ e.kind }}</span
              ><em>{{
                itemTitle(e.source === selected.id ? e.target! : e.source!)
              }}</em>
            </button>
          </details>
          <dl>
            <template v-for="(value, key) in selected.props" :key="key"
              ><dt>{{ key }}</dt>
              <dd>
                {{
                  selected.nodeType?.property === key
                    ? selected.nodeType.name + " (" + value + ")"
                    : value
                }}
              </dd></template
            >
          </dl>
          <q-btn
            v-if="editor && !selected.source"
            class="q-mb-sm q-mr-sm"
            unelevated
            color="teal-8"
            no-caps
            icon="edit"
            label="Edit properties"
            :disable="store.busy"
            @click="editing = true"
          />
          <PropertyEditor
            v-if="editor && editing && !selected.source"
            :editor="editor"
            :id="selected.id"
            @close="editing = false"
            @saved="saved"
          />
          <div class="traverse" v-if="!selected.source">
            <small>Traversal</small>
            <select aria-label="Direction" v-model="direction">
              <option value="both">Both directions</option>
              <option value="in">Incoming</option>
              <option value="out">Outgoing</option>
            </select>
            <select aria-label="Relationship type" v-model="edgeType">
              <option value="">All types</option>
              <option v-for="rel in live.relationships" :key="rel.name">
                {{ rel.name }}
              </option>
            </select>
            <q-btn
              outline
              no-caps
              label="Expand neighbors"
              icon="open_with"
              :disable="store.busy"
              @click="expand(selected.id)"
            />
            <select aria-label="Path destination" v-model="destination">
              <option value="">Select destination</option>
              <option
                v-for="v in vertices.filter((n) => n.id !== selected?.id)"
                :value="v.id"
                :key="v.id"
              >
                {{ title(v) }} · {{ v.id }}
              </option>
            </select>
            <q-btn
              flat
              no-caps
              label="Shortest path"
              icon="route"
              :disable="
                store.busy ||
                !vertices.some((v) => v.id === destination && v !== selected)
              "
              @click="expand(selected.id, true)"
            />
          </div>
        </template>
        <template v-else>
          <small>Result index</small>
          <input
            v-if="store.items.length"
            type="search"
            v-model="filter"
            placeholder="Find by name, type or value"
            aria-label="Search results"
          />
          <p v-if="store.items.length && !indexItems.length">
            No matching elements
          </p>
          <p v-if="!vertices.length">
            Select a node or relationship to inspect its properties.
          </p>
          <button v-for="v in indexItems" :key="v.id" @click="choose(v.id)">
            <q-icon
              :name="v.source ? 'trending_flat' : 'lens'"
              :size="v.source ? '19px' : '11px'"
              :style="{ color: styleFor(v).color }"
            /><span>{{ title(v) }}</span>
            <em
              v-if="
                v.source ||
                (title(v) !== displayKind(v) &&
                  !title(v).startsWith(displayKind(v) + ' '))
              "
              >{{
                v.source && title(v) === v.kind
                  ? v.source + " → " + v.target
                  : displayKind(v)
              }}</em
            >
          </button>
        </template>
      </aside>
    </div>
  </section>
</template>
<style scoped>
.view-controls,
.facets,
.trail {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 8px 14px;
  overflow: auto;
  flex: none;
  border-bottom: var(--line);
}
.trail {
  padding: 0 0 8px;
  margin-bottom: 12px;
  color: #53717e;
  font-size: 12px;
}
.trail span {
  margin-right: auto;
}
.cn-browser .view-controls button,
.cn-browser .facets button,
.view-controls select {
  white-space: nowrap;
  cursor: pointer;
  font: 550 12px system-ui;
  min-width: fit-content;
  padding: 6px 9px;
  border-radius: 6px;
  color: #365362;
}
.view-controls select {
  background: white;
  border: var(--line);
  min-width: 104px;
  max-width: 180px;
}
.seg {
  display: flex;
  padding: 2px;
  background: #edf3f5;
  border-radius: 7px;
}
.cn-browser .seg button[aria-pressed="true"],
.cn-browser .facets button[aria-pressed="true"] {
  color: white;
  background: #0a716c;
}
.cn-browser .toggle {
  color: #7544ac;
  background: #f2ecfc;
}
.facets i {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  margin-right: 6px;
}
.facets {
  padding-block: 3px;
}
.viewport {
  position: relative;
  display: flex;
  flex: 1;
  min-height: 0;
}
.group-info {
  color: #007569;
  font-weight: 600;
}
.cn-stage .welcome {
  pointer-events: auto;
  top: 44%;
  transform: translateY(-50%);
  padding: 16px;
}
.welcome h2 {
  margin: 8px 0;
  color: #153643;
  font-size: 22px;
}
.welcome .q-btn {
  margin: 4px;
}
.neighbors {
  margin: 14px 0;
  color: #15706d;
}
.neighbors summary {
  cursor: pointer;
  font-size: 13px;
  font-weight: 600;
}
.neighbors[open] {
  max-height: 180px;
  overflow: auto;
}
.facts input {
  width: min(380px, 65%);
  margin: 14px;
  padding: 8px;
  border: var(--line);
  border-radius: 7px;
}
.facts button:not(.q-btn) {
  color: #007569;
  font-weight: 600;
}
.cn-table td button.cell-link:not(.q-btn) {
  color: #007569;
  text-decoration: underline;
}
.cn-table tr:hover td {
  background: #f3faf9;
}
.cn-table th button:not(.q-btn) {
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  font-weight: 650;
}
.cn-browser button:focus-visible {
  outline: 2px solid #00998a;
  outline-offset: -2px;
}
.graph-actions {
  position: absolute;
  bottom: 15px;
  right: 12px;
  display: flex;
  align-items: center;
  gap: 6px;
  color: #0a7067;
  font-size: 12px;
  background: white;
  border-radius: 6px;
}
.item-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  color: #46616f;
  margin-top: 8px;
}
.export-alt {
  color: #007569;
  text-decoration: none;
  font-weight: 600;
}
.cn-query .utilities .q-btn {
  background: none;
  color: #405967;
}
.cn-query .utilities [aria-pressed="true"] {
  color: #ab6900;
}
@media (max-width: 1050px) {
  .graph-actions {
    bottom: 68px;
    flex-wrap: wrap;
  }
}
.traverse {
  display: grid;
  gap: 8px;
  margin-top: 16px;
}
.traverse select {
  width: 100%;
  min-width: 0;
  background: white;
  border: var(--line);
  border-radius: 5px;
  padding: 8px;
  color: inherit;
}
.cn-browser {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: #fff;
  color: #1c3443;
  font:
    14px/1.45 system-ui,
    sans-serif;
  --line: 1px solid #dce3e6;
  min-width: 0;
}
header,
.cn-tabs,
.cn-tools,
.cn-query {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 20px;
}
header {
  background: #122c38;
  color: white;
  min-height: 54px;
  flex-wrap: wrap;
}
header strong {
  font-size: 17px;
}
header span {
  color: #abd5cf;
  margin-right: auto;
}
.cn-query {
  padding-block: 14px;
  border-bottom: var(--line);
}
.cn-query > div {
  display: grid;
  text-align: left;
}
.cn-query .q-btn {
  background: #007569;
  color: white;
}
button:not(.q-btn) {
  cursor: pointer;
  border: none;
  background: none;
  color: #46616f;
  font: inherit;
  padding: 5px;
  text-align: left;
}
button:not(.q-btn):hover {
  background: #ecf5f4;
}
.cn-tabs {
  border-bottom: var(--line);
  color: #516672;
  font-size: 13px;
  flex-wrap: wrap;
}
.cn-tabs button {
  padding: 12px 8px;
  text-transform: capitalize;
}
.cn-tabs button[aria-pressed="true"] {
  color: #006e64;
  box-shadow: inset 0 -3px;
  font-weight: 650;
}
.metrics {
  margin-left: auto;
}
.export,
.commit {
  display: flex;
  align-items: center;
  gap: 4px;
  color: #007569;
  text-decoration: none;
  font-weight: 600;
}
.export:hover {
  text-decoration: underline;
}
.cn-query button:not(.q-btn) {
  display: flex;
  gap: 8px;
  align-items: center;
  font-size: 13px;
  font-weight: 550;
}
.cn-query button:disabled {
  opacity: 0.55;
}
.cn-query button i,
.export i {
  font-size: 17px;
}
.actions {
  gap: 4px;
}
.actions .q-btn {
  border-radius: 7px;
}
.cn-stage {
  display: flex;
  flex-direction: column;
}
.focus-graph .cn-query,
.focus-graph .cn-work > nav,
.focus-graph aside {
  display: none !important;
}
.endpoints em {
  margin: 0;
  width: 40px;
}
.cn-work {
  display: flex;
  min-height: 0;
  flex: 1;
}
.cn-stage,
.cn-table {
  position: relative;
  flex: 1;
  min-width: 0;
  overflow: auto;
}
.cn-canvas {
  flex: 1;
  min-height: 0;
  position: relative;
  background:
    radial-gradient(#dce4e5 0.85px, transparent 1px) 0 0/19px 19px,
    #fafbf9;
}
.cn-tools {
  position: absolute;
  bottom: 15px;
  left: 16px;
  background: white;
  border: var(--line);
  border-radius: 6px;
  padding: 4px;
  gap: 5px;
  box-shadow: 0 3px 12px #2039430d;
}
.cn-tools select {
  background: white;
  border: none;
  color: #375767;
  font: 550 12px system-ui;
  padding: 6px;
  cursor: pointer;
}
aside input {
  border: var(--line);
  border-radius: 6px;
  padding: 8px;
  width: 100%;
  margin-bottom: 8px;
  font: 13px system-ui;
}
aside button span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cn-empty {
  position: absolute;
  top: 45%;
  width: 100%;
  text-align: center;
  pointer-events: none;
  color: #586e77;
}
aside {
  width: clamp(235px, 22%, 350px);
  min-width: 218px;
  border-left: var(--line);
  padding: 18px;
  overflow: auto;
  overflow-wrap: anywhere;
}
aside button:not(.q-btn) {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 10px 0;
  border-bottom: var(--line);
}
em {
  margin-left: auto;
  font-style: normal;
  font-size: 11px;
  color: #516672;
}
small,
dt {
  display: block;
  color: #57707c;
  font-size: 11px;
  font-weight: 650;
  letter-spacing: 1px;
  text-transform: uppercase;
  margin-bottom: 8px;
}
dd {
  margin: 0 0 16px;
  white-space: pre-wrap;
}
h2 {
  font: 600 20px/1.3 system-ui;
  margin: 16px 0 6px;
}
[role="alert"] {
  padding: 10px 20px;
  background: #fff0e8;
  color: #912c12;
  overflow: auto;
  max-height: 120px;
}
table {
  border-collapse: collapse;
  width: 100%;
  text-align: left;
  font: 13px monospace;
}
td,
th {
  padding: 12px;
  border: var(--line);
  min-width: 100px;
  max-width: 380px;
  overflow-wrap: anywhere;
}
th {
  position: sticky;
  top: 0;
  background: #edf3f4;
}
@media (max-width: 700px) {
  .cn-work > .cn-stage {
    min-height: 380px;
    flex-shrink: 0;
  }
  .cn-work {
    overflow: auto;
  }
  .cn-browser .cn-work > nav,
  .cn-browser aside {
    flex-shrink: 0;
    max-height: 220px;
    min-height: 130px;
  }
  .cn-browser .view-controls {
    padding: 5px;
    gap: 4px;
  }
  .cn-browser .view-controls select {
    flex: 1;
  }
  .cn-browser .graph-actions {
    bottom: 42px;
  }
  .cn-browser .cn-tools {
    padding: 0 2px;
  }
  .cn-browser .cn-tabs {
    gap: 4px;
  }
  .cn-browser .cn-tabs button {
    padding: 6px 4px;
  }
  .cn-browser .welcome svg {
    display: none;
  }
  .cn-browser .welcome {
    font-size: 12px;
    top: 42%;
    padding: 4px;
  }
  .cn-browser header {
    padding-block: 6px;
  }
  header strong {
    font-size: 14px;
  }
  header span {
    font-size: 11px;
  }
  .cn-tools {
    left: 6px;
    bottom: 6px;
    gap: 0;
  }
  .cn-tools select {
    width: 85px;
  }
  .cn-work {
    flex-direction: column;
  }
  aside {
    width: 100%;
    height: 28%;
    border-top: var(--line);
  }
  .cn-query,
  .cn-tabs,
  header {
    padding-inline: 8px;
    gap: 6px;
  }
  .cn-query {
    flex-wrap: wrap;
  }
  .cn-query > .presets {
    display: flex;
    width: 100%;
  }
  .cn-tabs {
    font-size: 11px;
  }
}
</style>
<style>
.cn-history {
  width: min(440px, 90vw);
  padding: 14px;
  max-height: 45vh;
  color: #284354;
}
.cn-history button {
  display: block;
  width: 100%;
  text-align: left;
  padding: 12px 6px;
  background: white;
  border: none;
  border-top: 1px solid #e4eced;
  cursor: pointer;
  font: 13px/1.5 monospace;
  overflow-wrap: anywhere;
}
.cn-history button:hover {
  background: #edf7f6;
}
.cn-history strong {
  display: block;
  margin-bottom: 10px;
}
</style>
