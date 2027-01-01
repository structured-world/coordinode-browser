<script setup lang="ts">
import { QIcon } from "quasar";
import { onBeforeUnmount, provide } from "vue";
import { language, languageKey } from "../cypher/language";
import { useLiveSchema } from "../composables/useLiveSchema";
import { useWorkbench } from "../composables/useWorkbench";
import type { Execute, Explain } from "../graph/graph";
import type { LoadSchema } from "../cypher/schema";
import type { Editor } from "../graph/properties";
import type { Tools } from "../services/tools";
import GraphWorkspace from "./GraphWorkspace.vue";
const props = defineProps<{
  execute: Execute;
  source: string;
  workspace?: string;
  explain?: Explain;
  schema?: LoadSchema;
  editor?: Editor;
  tools?: Tools;
  readOnly?: boolean;
}>();
const book = useWorkbench(() => props.workspace);
const service = language();
provide(languageKey, service);
onBeforeUnmount(() => service.stop("Workspace closed"));
const catalog = useLiveSchema(props);
const { tabs, active, open, close } = book;
function rename(t: (typeof tabs.value)[number]) {
  const name = prompt("Tab name", t.name.value)?.trim();
  if (name) t.name.value = name;
}
</script>
<template>
  <GraphWorkspace
    v-for="tab in tabs"
    v-show="active === tab.id"
    :key="tab.id"
    v-bind="props"
    :editor="readOnly ? undefined : editor"
    :tab="tab"
    :book="book"
    :catalog="catalog"
  >
    <slot v-if="active === tab.id" />
    <template #tabs="{ show, format, count }">
      <div v-if="active === tab.id" class="cn-desk">
        <div class="sheets">
          <div
            v-for="t in tabs"
            :key="t.id"
            :class="{ active: t.id === active }"
          >
            <button
              :aria-pressed="t.id === active"
              title="Double-click to rename"
              @click="active = t.id"
              @dblclick="rename(t)"
            >
              {{ t.name.value }} {{ t.store.busy ? "…" : "" }}
            </button>
            <button
              v-if="tabs.length > 1"
              :aria-label="'Close ' + t.name.value"
              :disabled="t.store.busy"
              @click="close(t.id)"
            >
              <q-icon name="close" />
            </button>
          </div>
          <button
            aria-label="New query tab"
            title="New query tab"
            @click="open()"
          >
            <q-icon name="add" size="18px" />
          </button>
        </div>
        <span v-if="readOnly">Read only</span>
        <button @click="show('Parameters')">
          <q-icon name="tune" /> Parameters {{ count || "" }}
        </button>
        <button @click="format()">
          <q-icon name="format_align_left" /> Format
        </button>
        <button @click="show('Library')">
          <q-icon name="folder_open" /> Library
        </button>
        <button @click="show('Results')">
          <q-icon name="difference" /> Results
        </button>
        <button @click="show('Retrieval')">
          <q-icon name="radar" /> Retrieval
        </button>
      </div>
    </template>
  </GraphWorkspace>
</template>
<style scoped>
.cn-desk,
.sheets,
.sheets > div {
  display: flex;
  align-items: stretch;
  white-space: nowrap;
  min-height: 34px;
}
.cn-desk {
  font: 12px system-ui;
  background: #f2f6f7;
  color: #325566;
  overflow: auto;
  flex: none;
  border-bottom: 1px solid #d5e1e4;
  padding-inline: 12px;
}
.sheets {
  overflow: auto;
  min-width: 125px;
  margin-right: auto;
}
.cn-desk button {
  font: 600 12px system-ui;
  color: inherit;
  background: transparent;
  cursor: pointer;
  border: none;
  padding: 6px 10px;
}
.cn-desk button:hover,
.sheets .active {
  color: #006e63;
  background: white;
}
.sheets .active {
  box-shadow: inset 0 -2px #007569;
}
.sheets div button:first-child {
  max-width: 175px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cn-desk span {
  align-self: center;
}
.cn-desk .q-icon {
  font-size: 16px;
}
</style>
