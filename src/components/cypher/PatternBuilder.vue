<script setup lang="ts">
import { QDialog, QCard, QBtn, QIcon } from "quasar";
import { computed, reactive, watch } from "vue";
import type { Schema } from "../../cypher/schema";
import { pattern, type Pattern } from "../../cypher/pattern";
import type { Lens } from "../../graph/scene";
const props = defineProps<{ schema: Schema; initial: Pattern }>();
defineEmits<{ close: []; apply: [Pattern, string, Lens, boolean] }>();
const form = reactive({ ...props.initial });
const modes = [
  ["nodes", "Nodes", "scatter_plot"],
  ["links", "Path", "east"],
  ["through", "Link record", "linear_scale"],
  ["reference", "ID field", "link"],
] as const;
const preview = computed(() => {
  try {
    return { ...pattern(form), error: undefined };
  } catch (e) {
    return { query: undefined, lens: undefined, error: (e as Error).message };
  }
});
const fields = (type: string) =>
  props.schema.labels.find((e) => e.name === type)?.properties;
watch(
  () => form.mode,
  () => (form.field = ""),
);
watch(
  () => form.start,
  () => {
    form.property = "";
    if (form.mode === "reference") form.field = "";
  },
);
</script>
<template>
  <q-dialog :model-value="true" @hide="$emit('close')">
    <q-card class="builder">
      <header>
        <h2>Build a pattern</h2>
        <q-btn
          dense
          flat
          icon="close"
          aria-label="Close builder"
          @click="$emit('close')"
        />
      </header>
      <div class="modes">
        <button
          v-for="[mode, name, icon] in modes"
          :key="mode"
          :aria-pressed="form.mode === mode"
          @click="form.mode = mode"
        >
          <q-icon :name="icon" /> {{ name }}
        </button>
      </div>
      <p v-if="form.mode === 'reference'">
        Draw a virtual arrow from a property to a matching node ID. Limit
        applies to starting nodes.
      </p>
      <p v-else-if="form.mode === 'through'">
        Show a record between two relationships as one arrow. Its fields remain
        available for inspection.
      </p>
      <p v-else>
        Build a read query using the connected database. Leave a type blank to
        match any.
      </p>
      <datalist id="pattern-labels">
        <option v-for="e in schema.labels" :key="e.name" :value="e.name">
          {{ e.count }}
        </option>
      </datalist>
      <datalist id="pattern-edges">
        <option v-for="e in schema.relationships" :key="e.name" :value="e.name">
          {{ e.count }}
        </option>
      </datalist>
      <datalist id="pattern-fields">
        <option v-for="f in fields(form.start)" :key="f">{{ f }}</option>
      </datalist>
      <datalist id="via-fields">
        <option v-for="f in fields(form.via)" :key="f">{{ f }}</option>
      </datalist>
      <div class="flow">
        <label
          >Start label<input
            list="pattern-labels"
            v-model="form.start"
            placeholder="Any label"
        /></label>
        <label v-if="form.mode === 'links' || form.mode === 'through'"
          >First relationship<input
            list="pattern-edges"
            v-model="form.first"
            placeholder="Type"
        /></label>
        <label v-if="form.mode === 'links'"
          >Follow<select v-model="form.direction">
            <option value="out">→ Outgoing</option>
            <option value="in">← Incoming</option>
            <option value="both">↔ Either</option>
          </select></label
        >
        <template v-if="form.mode === 'through'">
          <label
            >Link label<input
              list="pattern-labels"
              v-model="form.via"
              placeholder="Any label"
          /></label>
          <label
            >Link caption field<input
              list="via-fields"
              v-model="form.field"
              placeholder="Automatic"
          /></label>
          <label
            >Second relationship<input
              list="pattern-edges"
              v-model="form.second"
          /></label>
        </template>
        <label v-if="form.mode === 'reference'"
          >ID property<input list="pattern-fields" v-model="form.field"
        /></label>
        <label v-if="form.mode !== 'nodes'"
          >End label<input
            list="pattern-labels"
            v-model="form.end"
            placeholder="Any label"
        /></label>
      </div>
      <div class="flow">
        <label
          >Start property<input
            list="pattern-fields"
            v-model="form.property"
            placeholder="Optional"
        /></label>
        <label v-if="form.property"
          >Condition<select v-model="form.condition">
            <option value="present">Exists</option>
            <option value="equals">Text equals</option>
            <option value="contains">Text contains</option>
            <option value="integer">Integer equals</option>
          </select></label
        >
        <label v-if="form.property && form.condition !== 'present'"
          >Filter value<input v-model="form.value"
        /></label>
        <label
          >Limit<input
            type="number"
            min="1"
            max="500"
            v-model.number="form.limit"
        /></label>
      </div>
      <pre>{{ preview.query || preview.error }}</pre>
      <footer>
        <q-btn
          flat
          no-caps
          label="Send to editor"
          :disable="!preview.query"
          @click="
            preview.query &&
            $emit('apply', { ...form }, preview.query, preview.lens, false)
          "
        /><q-btn
          color="teal-8"
          unelevated
          no-caps
          icon="play_arrow"
          label="Explore"
          :disable="!preview.query"
          @click="
            preview.query &&
            $emit('apply', { ...form }, preview.query, preview.lens, true)
          "
        />
      </footer>
    </q-card>
  </q-dialog>
</template>
<style scoped>
.builder {
  width: 720px;
  max-width: 94vw;
  padding: 24px;
  color: #183541;
  font: 14px/1.5 system-ui;
}
header,
.modes,
.flow,
footer {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
h2 {
  font: 650 20px system-ui;
  margin: 0 auto 0 0;
}
.modes {
  margin: 18px 0 10px;
  gap: 4px;
  padding: 4px;
  background: #edf3f5;
  border-radius: 8px;
}
.modes button {
  flex: 1;
  white-space: nowrap;
  cursor: pointer;
  background: none;
  border: none;
  padding: 9px;
  color: #46616f;
  font: 600 13px system-ui;
}
button[aria-pressed="true"] {
  background: white;
  color: #006e64;
  box-shadow: 0 2px 6px #17364118;
  border-radius: 6px;
}
.flow {
  margin: 15px 0;
  align-items: end;
}
label {
  flex: 1 1 124px;
  color: #476271;
  font: 600 12px system-ui;
}
input,
select {
  margin-top: 5px;
  width: 100%;
  border: 1px solid #cbd9df;
  border-radius: 6px;
  padding: 9px;
  background: white;
  color: #183541;
  font: 14px system-ui;
}
pre {
  background: #102d3a;
  color: #c3e9e3;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  padding: 16px;
  border-radius: 8px;
  font: 13px/1.7 monospace;
}
footer {
  justify-content: flex-end;
}
</style>
