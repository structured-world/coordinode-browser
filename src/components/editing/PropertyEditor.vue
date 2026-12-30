<script setup lang="ts">
import { QBtn, QDialog, QCard, QInput, QSelect, QSpinner } from "quasar";
import { computed, ref, shallowRef, onMounted, onBeforeUnmount } from "vue";
import {
  InvalidScalar,
  type Editor,
  type Field,
  type Snapshot,
} from "../../graph/properties";
import type { Row } from "../../graph/graph";

const props = defineProps<{ id: string; editor: Editor }>();
const emit = defineEmits<{ close: []; saved: [row: Row] }>();
const snapshot = shallowRef<Snapshot>();
const draft = ref<Field[]>([]);
const pending = ref(false);
const error = ref("");
const mustReload = ref(false);
const controller = new AbortController();
const changes = computed(() =>
  draft.value.filter(
    (field, i) => field.text !== snapshot.value?.fields[i]?.text,
  ),
);
const previous = ref<Field[]>([]);
onMounted(load);
onBeforeUnmount(() => controller.abort());

async function load() {
  pending.value = true;
  error.value = "";
  try {
    const latest = await props.editor.load(props.id, controller.signal);
    if (changes.value.length) previous.value = changes.value;
    snapshot.value = latest;
    draft.value = latest.fields.map((f) => ({ ...f }));
    mustReload.value = false;
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    pending.value = false;
  }
}
function restore(field: Field) {
  const current = draft.value.find(
    (item) => item.key === field.key && item.type === field.type,
  );
  if (current) current.text = field.text;
}
async function save() {
  if (
    pending.value ||
    mustReload.value ||
    !snapshot.value ||
    !changes.value.length
  )
    return;
  error.value = "";
  pending.value = true;
  try {
    const row = await props.editor.save(
      snapshot.value,
      changes.value,
      controller.signal,
    );
    emit("saved", row);
  } catch (e) {
    mustReload.value = !(e instanceof InvalidScalar);
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    pending.value = false;
  }
}
</script>
<template>
  <q-dialog :model-value="true" persistent>
    <q-card class="cn-edit">
      <header>
        <h2>Edit node properties</h2>
        <span>Node {{ id }}</span>
      </header>
      <p>
        Editing the latest committed values. Only changed fields will be
        written.
      </p>
      <q-spinner v-if="pending" aria-label="Working" />
      <div v-if="error" role="alert">{{ error }}</div>
      <section v-if="previous.length">
        <strong>Previous draft</strong>
        <div v-for="field in previous" :key="field.key">
          <code>{{ field.key }} = {{ JSON.stringify(field.text) }}</code>
          <q-btn
            v-if="
              draft.some((f) => f.key === field.key && f.type === field.type)
            "
            flat
            no-caps
            label="Use draft"
            @click="restore(field)"
            :disable="pending"
          />
        </div>
      </section>
      <p v-if="snapshot && !draft.length">
        No editable scalar properties on this node.
      </p>
      <form @submit.prevent="save">
        <div v-for="(field, i) in draft" :key="field.key">
          <q-select
            v-if="field.type === 'Boolean'"
            v-model="field.text"
            :label="field.key"
            :options="['true', 'false']"
            outlined
            dense
            :disable="pending || mustReload"
          />
          <q-input
            v-else
            v-model="field.text"
            :label="field.key"
            :type="field.type === 'String' ? 'textarea' : 'text'"
            :autogrow="field.type === 'String'"
            outlined
            dense
            :disable="pending || mustReload"
          />
          <small
            >{{ field.type
            }}<template v-if="field.text !== snapshot?.fields[i]?.text">
              · Was {{ JSON.stringify(snapshot?.fields[i]?.text) }}</template
            ></small
          >
        </div>
        <footer>
          <q-btn
            flat
            no-caps
            label="Cancel"
            :disable="pending"
            @click="emit('close')"
          />
          <q-btn
            v-if="mustReload || !snapshot"
            no-caps
            unelevated
            label="Reload"
            color="teal-8"
            :disable="pending"
            @click="load"
          />
          <q-btn
            v-else
            type="submit"
            no-caps
            unelevated
            label="Save changes"
            color="teal-8"
            :disable="pending || !changes.length"
          />
        </footer>
      </form>
    </q-card>
  </q-dialog>
</template>
<style scoped>
.cn-edit {
  width: 490px;
  max-width: 95vw;
  padding: 22px;
  color: #1c3443;
  overflow-wrap: anywhere;
}
header,
footer,
section div {
  display: flex;
  align-items: center;
  gap: 12px;
  justify-content: space-between;
}
h2 {
  font: 600 19px/1.4 system-ui;
  margin: 0;
}
header span,
p,
small {
  color: #516672;
}
p {
  margin: 8px 0 16px;
}
section,
[role="alert"] {
  padding: 12px;
  background: #fff2dc;
  margin-bottom: 12px;
}
[role="alert"] {
  color: #8f311b;
}
form > div {
  margin: 14px 0;
}
footer {
  justify-content: flex-end;
  position: sticky;
  bottom: -22px;
  background: white;
  padding: 12px 0;
}
</style>
