import { ref, watch } from "vue";
import { listProcedures, type LoadSchema, type Schema } from "../cypher/schema";
import type { Execute } from "../graph/graph";

export function useLiveSchema(connection: {
  schema?: LoadSchema | undefined;
  execute: Execute;
}) {
  const catalog = ref<Schema>({ labels: [], relationships: [] });
  const schemaError = ref("");
  const loading = ref(false);
  let request: AbortController | undefined;
  async function refresh() {
    if (!connection.schema) return;
    request?.abort();
    const { signal } = (request = new AbortController());
    loading.value = true;
    schemaError.value = "";
    try {
      const result = await connection.schema(signal);
      if (signal.aborted) return;
      catalog.value = result;
      if (!result.procedures) {
        try {
          const { rows } = await connection.execute(listProcedures, signal);
          if (signal.aborted) return;
          catalog.value.procedures = rows.flatMap(({ fields }) => {
            const { name, signature, description } = fields;
            return name && signature && description !== undefined
              ? [{ name, signature, description }]
              : [];
          });
        } catch (error) {
          if (signal.aborted) return;
          schemaError.value = "Procedure catalog unavailable: " + String(error);
        }
      }
      async function count(entries: Schema["labels"], statement: string) {
        if (!entries.some((e) => e.count === undefined)) return;
        const { rows } = await connection.execute(statement, signal);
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
    () => connection.schema,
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
  return { catalog, refresh, loading, schemaError };
}
