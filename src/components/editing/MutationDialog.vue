<script setup lang="ts">
import { QDialog, QCard, QBtn } from "quasar";
import { ref, shallowRef, onMounted, onBeforeUnmount } from "vue";
import {
  identifier,
  nodeId,
  project,
  type Execute,
  type Row,
  type Item,
} from "../../graph/graph";
import { parseScalar, type Field } from "../../graph/properties";
import type { Schema } from "../../cypher/schema";
const props = defineProps<{
  execute: Execute;
  schema: Schema;
  edge: Item | null;
  start?: Item | undefined;
  vertices: Item[];
}>();
const emit = defineEmits<{ close: []; saved: [Row] }>();
const edge = shallowRef(props.edge);
const key = props.schema.relationships.find(
  (t) => t.name === props.edge?.kind,
)?.discriminator;
const fields = ref<Field[]>(
  props.edge || props.start ? [] : [{ key: "name", type: "String", text: "" }],
);
const ready = ref(!props.edge);
const existing = ref(0);
const label = ref("");
const destination = ref("");
const error = ref("");
const pending = ref(false);
const controller = new AbortController();
onBeforeUnmount(() => controller.abort());
onMounted(async () => {
  const item = props.edge;
  if (!item) return;
  try {
    if (!/^\d+$/.test(item.source!) || !/^\d+$/.test(item.target!))
      throw Error("Invalid relationship endpoints");
    const lookup =
      "MATCH p = (a)-[r:" +
      identifier(item.kind) +
      "]->(b) WHERE id(a) = " +
      item.source +
      " AND id(b) = " +
      item.target +
      " RETURN p, r LIMIT 500";
    const { rows } = await props.execute(lookup, controller.signal);
    const current = project(rows).find((v) => v.id === item.id);
    if (!current)
      throw Error(
        "Relationship not found. Return the path with its relationship to identify parallel edges.",
      );
    if (current.parallel && !key)
      throw Error("Refresh the schema to identify the parallel edge");
    edge.value = current;
    fields.value = Object.entries(current.types ?? {})
      .filter(([k]) => k !== key)
      .map(([k, type]) => ({ key: k, type, text: current.props[k]! }));
    existing.value = fields.value.length;
    ready.value = true;
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  }
});
async function save() {
  if (pending.value || !ready.value) return;
  const record = edge.value;
  error.value = "";
  pending.value = true;
  try {
    const edge = record;
    if (!edge && !label.value.trim()) throw Error("Enter a label");
    if (
      fields.value.some((f) => !f.key.trim()) ||
      new Set(fields.value.map((f) => f.key)).size !== fields.value.length
    )
      throw Error("Enter unique property names");
    const changes = fields.value.filter(
      (f) =>
        !edge ||
        !Object.hasOwn(edge.props, f.key) ||
        edge.props[f.key] !== f.text,
    );
    const params = Object.fromEntries(
      changes.map((f, i) => ["value" + i, parseScalar(f)]),
    );
    let query: string;
    if (edge) {
      if (!changes.length) throw Error("Change a property before saving");
      const conditions = ["id(a) = " + edge.source, "id(b) = " + edge.target];
      function guard(k: string) {
        const type = edge!.types?.[k];
        if (!type)
          throw Error(
            "Return the relationship with its typed properties to edit " + k,
          );
        const name = "before" + conditions.length;
        params[name] = parseScalar({ key: k, type, text: edge!.props[k]! });
        conditions.push("r." + identifier(k) + " = $" + name);
      }
      if (key) guard(key);
      for (const field of changes) {
        if (field.key === key)
          throw Error("Relationship identity is immutable");
        if (Object.hasOwn(edge.props, field.key)) guard(field.key);
        else conditions.push("r." + identifier(field.key) + " IS NULL");
      }
      query =
        "MATCH p = (a)-[r:" +
        identifier(edge.kind) +
        "]->(b) WHERE " +
        conditions.join(" AND ") +
        " SET " +
        changes
          .map((f, i) => "r." + identifier(f.key) + " = $value" + i)
          .join(", ") +
        " RETURN p, r";
    } else {
      const map = changes.length
        ? " {" +
          changes.map((f, i) => identifier(f.key) + ": $value" + i).join(", ") +
          "}"
        : "";
      if (props.start) {
        if (!destination.value) throw Error("Choose a destination");
        // Only MATCH binds a path. Read back the created edge in the same statement,
        // including its typed discriminator, to preserve parallel edge identity.
        const relation = identifier(label.value) + map;
        query =
          "MATCH (a) WHERE id(a) = " +
          nodeId(props.start.id) +
          " MATCH (b) WHERE id(b) = " +
          nodeId(destination.value) +
          " CREATE (a)-[:" +
          relation +
          "]->(b) WITH a,b MATCH p = (a)-[r:" +
          relation +
          "]->(b) RETURN p, r";
      } else
        query = "CREATE (n:" + identifier(label.value) + map + ") RETURN n";
    }
    const result = await props.execute(query, controller.signal, params);
    if (!result.rows.length && props.start)
      throw Error(
        "No relationship returned. Refresh both endpoints before trying again.",
      );
    if (!result.rows.length)
      throw Error(
        "Relationship changed or was removed. Reopen after refreshing the result.",
      );
    emit("saved", result.rows[0]!);
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    pending.value = false;
  }
}
</script>
<template>
  <q-dialog :model-value="true" persistent>
    <q-card class="mutation">
      <h2>
        {{
          edge ? "Edit relationship" : start ? "Connect nodes" : "Create node"
        }}
      </h2>
      <p v-if="edge">{{ edge.source }} → {{ edge.target }} · {{ edge.kind }}</p>
      <div v-else-if="start">
        <p>From {{ start.caption }} · {{ start.id }}</p>
        <label
          >New relationship type<input
            list="cn-relationships"
            v-model.trim="label"
        /></label>
        <datalist id="cn-relationships">
          <option v-for="e in schema.relationships" :key="e.name">
            {{ e.name }}
          </option>
        </datalist>
        <label
          >Destination node<select
            v-model="destination"
            aria-label="Destination node"
          >
            <option value="">Select a node</option>
            <option v-for="v in vertices" :key="v.id" :value="v.id">
              {{ v.caption }} · {{ v.id }}
            </option>
          </select></label
        >
      </div>
      <label v-else
        >Node label<input
          aria-label="Node label"
          v-model.trim="label"
          list="cn-labels"
          placeholder="Choose or enter a label"
      /></label>
      <datalist id="cn-labels">
        <option v-for="l in schema.labels" :key="l.name" :value="l.name" />
      </datalist>
      <div class="field" v-for="(f, i) in fields" :key="i">
        <input
          v-model="f.key"
          :aria-label="'Property name ' + (i + 1)"
          :disabled="i < existing"
          placeholder="Property"
        />
        <select
          v-model="f.type"
          :aria-label="'Property type ' + (i + 1)"
          :disabled="i < existing"
        >
          <option
            v-for="t in [
              'String',
              'Integer',
              'Float',
              'Boolean',
              'Timestamp (µs)',
            ]"
            :key="t"
          >
            {{ t }}
          </option>
        </select>
        <input
          v-model="f.text"
          :aria-label="'Value of ' + f.key"
          placeholder="Value"
        />
        <q-btn
          v-if="i >= existing"
          flat
          dense
          icon="remove"
          aria-label="Remove field"
          @click="fields.splice(i, 1)"
        />
      </div>
      <q-btn
        flat
        no-caps
        icon="add"
        label="Add property"
        :disable="!ready || pending"
        @click="fields.push({ key: '', type: 'String', text: '' })"
      />
      <p role="alert" v-if="error">{{ error }}</p>
      <footer>
        <q-btn
          flat
          no-caps
          label="Cancel"
          :disable="pending"
          @click="emit('close')"
        /><q-btn
          color="teal-8"
          unelevated
          no-caps
          :loading="pending"
          :disable="!ready"
          :label="
            edge
              ? 'Save relationship'
              : start
                ? 'Create relationship'
                : 'Create node'
          "
          @click="save"
        />
      </footer>
    </q-card>
  </q-dialog>
</template>
<style scoped>
.mutation {
  padding: 24px;
  width: 650px;
  color: #213e4b;
}
h2 {
  font: 650 20px system-ui;
  margin: 0 0 18px;
}
.field,
footer {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 12px 0;
}
input,
select {
  min-width: 0;
  width: 100%;
  border: 1px solid #c8d6dc;
  border-radius: 5px;
  padding: 8px;
  background: white;
}
select {
  max-width: 130px;
}
footer {
  justify-content: flex-end;
}
[role="alert"] {
  color: #a53617;
}
</style>
