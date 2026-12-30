import { defineStore } from "pinia";
import { ref, shallowRef } from "vue";
import {
  project,
  nodes,
  type Explain,
  type Execute,
  type Row,
  type Item,
} from "../graph/graph";

export const useExplorer = defineStore("coordinode-browser", () => {
  const query = ref(nodes),
    items = shallowRef<Item[]>([]),
    rows = shallowRef<Row[]>([]),
    selected = ref(""),
    busy = ref(false),
    error = ref(""),
    ms = ref<number>(),
    view = ref("graph");
  let request: AbortController | undefined;
  const committed = ref(false);
  const history = ref<string[]>([]);
  const plan = ref<{
    text: string;
    profile: boolean;
    executionMs?: number | undefined;
  }>();
  const expansions = shallowRef<{ root: string; ids: Set<string> }[]>([]);
  const pathIds = shallowRef<string[]>([]);
  function collapse() {
    const last = expansions.value.at(-1);
    if (!last || busy.value) return;
    // A user may have connected a newly expanded node after the expansion.
    items.value = items.value.filter(
      (i) =>
        !last.ids.has(i.id) &&
        !(i.source && (last.ids.has(i.source) || last.ids.has(i.target!))),
    );
    selected.value = last.root;
    expansions.value = expansions.value.slice(0, -1);
    pathIds.value = [];
    error.value = "";
  }
  function clear() {
    request?.abort();
    request = undefined;
    busy.value = false;
    items.value = [];
    rows.value = [];
    selected.value = "";
    error.value = "";
    ms.value = undefined;
    committed.value = false;
    plan.value = undefined;
    expansions.value = [];
    pathIds.value = [];
    view.value = "graph";
  }
  async function run(
    execute: Execute,
    explain?: Explain,
    expand?: { root: string; query: string; path?: boolean },
  ) {
    if (busy.value || (!expand && !query.value.trim())) return;
    if (!expand) clear();
    const controller = (request = new AbortController());
    busy.value = true;
    error.value = "";
    const start = performance.now();
    try {
      const statement = expand ? expand.query : query.value;
      if (!expand)
        history.value = [
          statement,
          ...history.value.filter((q) => q !== statement),
        ].slice(0, 30);
      const prefix = /^\s*(EXPLAIN|PROFILE)\b\s*/i.exec(statement);
      const sql = statement.slice(prefix?.[0].length ?? 0);
      if (prefix) {
        if (!explain)
          throw Error("This connection does not provide query plans");
        const text = await explain(sql, controller.signal);
        if (controller.signal.aborted) return;
        const profile = prefix[1]!.toUpperCase() === "PROFILE";
        plan.value = { text, profile };
        view.value = "plan";
        if (!profile) {
          ms.value = Math.round(performance.now() - start);
          return;
        }
      }
      const {
        rows: result,
        committed: wrote,
        executionMs,
      } = await execute(sql, controller.signal);
      if (controller.signal.aborted) return;
      committed.value = wrote;
      const graph = project(result, expand ? items.value : []);
      if (expand) {
        const old = new Set(items.value.map((i) => i.id));
        const ids = new Set(
          graph.filter((i) => !old.has(i.id)).map((i) => i.id),
        );
        if (ids.size)
          expansions.value = [...expansions.value, { root: expand.root, ids }];
        pathIds.value = expand.path ? project(result).map((i) => i.id) : [];
      }
      if (!expand) rows.value = result;
      items.value = graph;
      ms.value = Math.round(performance.now() - start);
      if (plan.value && !expand) plan.value.executionMs = executionMs;
      view.value = prefix ? "plan" : graph.length ? "graph" : "table";
      if (expand && !result.length)
        error.value = expand.path
          ? "No path found within 10 hops."
          : "No adjacent relationships found.";
    } catch (e) {
      if (!controller.signal.aborted)
        error.value = e instanceof Error ? e.message : String(e);
    } finally {
      if (controller === request) busy.value = false;
    }
  }
  return {
    query,
    items,
    rows,
    selected,
    busy,
    error,
    ms,
    view,
    clear,
    run,
    committed,
    history,
    plan,
    expansions,
    collapse,
    pathIds,
  };
});
