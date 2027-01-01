import { test } from "node:test";
import assert from "node:assert/strict";
import { createPinia, setActivePinia, getActivePinia } from "pinia";
import { useExplorer } from "../src/stores/explorer.ts";
import { createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";
import { useWorkbench } from "../src/composables/useWorkbench.ts";

// Closing one mounted workspace must not erase a sibling's draft or results.
test("two explorers on one host keep independent state", () => {
  const host = createPinia();
  setActivePinia(host);
  const { store: a } = useExplorer(host, "first"),
    { store: b, dispose } = useExplorer(host, "second");
  a.query = "RETURN 'alpha'";
  b.query = "RETURN 'beta'";
  a.rows = [{ fields: { x: "alpha" }, paths: {} }];
  dispose();
  assert.equal(Object.hasOwn(host.state.value, b.$id), false);
  assert.equal(a.query, "RETURN 'alpha'");
  assert.equal(a.rows.length, 1);
  assert.equal(host.state.value[a.$id]?.query, a.query);
  assert.equal(getActivePinia() === host, true);
});

// Restoring a write must preserve its outcome without executing the statement again.
test("snapshots retain committed writes with and without returned rows", async () => {
  const app = createSSRApp({
    setup() {
      const book = useWorkbench(() => undefined);
      for (const rows of [[], [{ fields: { name: "Ada" }, paths: {} }]]) {
        const run = {
          ...book.draft(),
          query: "MATCH (n) DELETE n" + (rows.length ? " RETURN n.name AS name" : ""),
          committed: true,
          stats: {},
          rows,
          ms: 1,
          at: Date.now(),
        };
        book.remember(run);
        const { store } = book.restore(book.runs.value[0]!);
        assert.equal(store.committed, true);
        assert.deepEqual(store.rows, rows);
        assert.equal(book.restore({ ...run, committed: false }).store.committed, false);
      }
      return () => null;
    },
  });
  app.use(createPinia());
  await renderToString(app);
});

// A draft collection that the browser cannot import must never replace a usable one.
test("saved collections obey the same limits as imports", async () => {
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key),
      setItem: (key: string, value: string) => values.set(key, value),
    },
  });
  const app = createSSRApp({
    setup() {
      const book = useWorkbench(() => "example");
      book.save("saved", true);
      const original = book.read("saved");
      for (let i = 0; i < 30; i++) book.open();
      assert.throws(() => book.save("saved", true), /30/);
      assert.equal(book.read("saved"), original);
      book.selected.value.store.query = "x".repeat(1048576);
      assert.throws(() => book.save("saved", false), /1 MiB/);
      assert.equal(book.read("saved"), original);
      return () => null;
    },
  });
  app.use(createPinia());
  await renderToString(app);
});
