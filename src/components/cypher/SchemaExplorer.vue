<script setup lang="ts">
import { QBtn } from "quasar";
import { computed, ref, onBeforeUnmount, watch } from "vue";
import { identifier, type Execute } from "../../graph/graph";
import { preview, type Schema } from "../../cypher/schema";
const props = defineProps<{
  execute: Execute;
  schema: Schema;
  loading: boolean;
  error: string;
}>();
defineEmits<{ refresh: []; query: [string] }>();
const filter = ref("");
const populated = ref(false);
const counts = ref(new Map<string, string>());
const pending = ref(false);
const message = ref("");
let request: AbortController | undefined;
watch(
  () => props.schema,
  () => {
    request?.abort();
    counts.value.clear();
    message.value = "";
  },
);
onBeforeUnmount(() => request?.abort());
const id = (edge: boolean, name: string, key: string) =>
  JSON.stringify([edge, name, key]);
async function countFields(edge: boolean, entry: Schema["labels"][number]) {
  const controller = (request = new AbortController());
  pending.value = true;
  message.value = "";
  const name = identifier(entry.name);
  const pattern = edge ? "()-[v:" + name + "]->()" : "(v:" + name + ")";
  try {
    const query =
      "MATCH " +
      pattern +
      " RETURN " +
      entry.properties
        .map((key, i) => "count(v." + identifier(key) + ") AS count" + i)
        .join(", ");
    const { rows } = await props.execute(query, controller.signal);
    if (controller.signal.aborted) return;
    entry.properties.forEach((key, i) => {
      const n = rows[0]?.fields["count" + i];
      if (n !== undefined) counts.value.set(id(edge, entry.name, key), n);
    });
  } catch (e) {
    if (!controller.signal.aborted) message.value = String(e);
  } finally {
    pending.value = false;
  }
}
const groups = computed(() => {
  const search = filter.value.trim().toLowerCase();
  return [
    { title: "Node labels", edge: false, entries: props.schema.labels },
    {
      title: "Relationship types",
      edge: true,
      entries: props.schema.relationships,
    },
  ].map((group) => ({
    ...group,
    entries: group.entries.flatMap((entry) => {
      if (populated.value && entry.count === 0n) return [];
      if (entry.name.toLowerCase().includes(search)) return [entry];
      const properties = entry.properties.filter((p) =>
        p.toLowerCase().includes(search),
      );
      return properties.length ? [{ ...entry, properties }] : [];
    }),
  }));
});
</script>
<template>
  <nav aria-label="Schema Explorer">
    <div class="heading">
      Schema Explorer
      <q-btn
        flat
        round
        dense
        size="sm"
        icon="refresh"
        aria-label="Refresh schema"
        :loading="loading"
        @click="$emit('refresh')"
      />
    </div>
    <input
      type="search"
      v-model="filter"
      placeholder="Filter types and properties"
      aria-label="Filter schema"
    />
    <p v-if="error" role="status">{{ error }}</p>
    <p v-if="message" role="status">{{ message }}</p>
    <label><input type="checkbox" v-model="populated" /> In use only</label>
    <section v-for="group in groups" :key="group.title">
      <h3>
        {{ group.title }} <span>{{ group.entries.length }}</span>
      </h3>
      <details
        v-for="entry in group.entries"
        :key="entry.name"
        :open="!!filter.trim()"
      >
        <summary>
          <button
            :title="'Preview ' + entry.name"
            @click.prevent="$emit('query', preview(entry.name, group.edge))"
          >
            {{ entry.name }}</button><span>{{ entry.count }}</span>
        </summary>
        <button
          v-if="entry.properties.length"
          class="count-fields"
          :disabled="pending"
          @click="countFields(group.edge, entry)"
        >
          Count properties
        </button>
        <div v-for="key in entry.properties" :key="key" class="property">
          <button
            class="field"
            @click="$emit('query', preview(entry.name, group.edge, key))"
          >
            {{ key }}
          </button>
          <span>{{ counts.get(id(group.edge, entry.name, key)) }}</span>
        </div>
        <small v-if="!entry.properties.length">No known properties</small>
      </details>
    </section>
  </nav>
</template>
<style scoped>
.property {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.count-fields {
  margin-left: 20px;
  font-size: 12px;
}
nav {
  width: clamp(222px, 21%, 340px);
  overflow: auto;
  border-right: var(--line);
  padding: 16px;
  background: #fcfdfd;
}
.heading,
h3 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-weight: 650;
}
input[type="search"] {
  width: 100%;
  margin: 12px 0;
  padding: 8px 10px;
  background: white;
  border: var(--line);
  border-radius: 5px;
  font: 13px system-ui;
  color: inherit;
}
h3 {
  font: 650 11px/1.5 system-ui;
  color: #526d79;
  text-transform: uppercase;
  letter-spacing: 1px;
  margin: 12px 0 6px;
}
label {
  display: flex;
  align-items: center;
  gap: 6px;
  color: #516c7b;
  font: 13px system-ui;
  cursor: pointer;
}
input[type="checkbox"] {
  accent-color: #007569;
}
span {
  float: right;
  color: #5a707b;
  font:
    12px/24px ui-monospace,
    monospace;
}
summary {
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  color: #55747b;
  padding: 4px 0;
}
summary::before {
  content: "";
  width: 7px;
  height: 7px;
  flex: none;
  border: solid currentColor;
  border-width: 0 1.5px 1.5px 0;
  transform: rotate(-45deg);
}
details[open] > summary::before {
  transform: rotate(45deg);
}
summary span {
  margin-left: auto;
}
summary:hover,
button:hover {
  background: #e8f4f2;
}
button {
  color: #046f65;
  max-width: 80%;
  background: none;
  border: none;
  cursor: pointer;
  overflow-wrap: anywhere;
  padding: 4px;
  text-align: left;
  font: 600 13px system-ui;
}
.field,
small {
  display: block;
  color: #405967;
  margin-left: 20px;
  font: 12px/1.5 monospace;
}
p {
  color: #9e4125;
  overflow-wrap: anywhere;
}
@media (max-width: 700px) {
  nav {
    width: 100%;
    max-height: 30%;
    border-bottom: var(--line);
  }
}
</style>
