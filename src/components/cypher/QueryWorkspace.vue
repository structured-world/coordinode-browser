<script setup lang="ts">
import { QIcon, QBtn, QMenu, ClosePopup as vClosePopup } from "quasar";
import { ref } from "vue";
import { nodes, links } from "../../graph/graph";
import type { Workbench } from "../../composables/useWorkbench";
import type { Schema } from "../../cypher/schema";
import CypherEditor from "./CypherEditor.vue";
const props = defineProps<{
  book: Workbench;
  store: Workbench["selected"]["value"]["store"];
  live: Schema;
  explain: boolean;
}>();
const emit = defineEmits<{ run: [] }>();
const { favorites, toggleFavorite } = props.book;
const codeEditor = ref<InstanceType<typeof CypherEditor>>();
defineExpose({ format: () => codeEditor.value?.format() });
</script>
<template>
  <div class="cn-query">
    <div class="presets">
      <button @click="store.query = nodes">
        <q-icon name="scatter_plot" /><span>Nodes</span></button
      ><button @click="store.query = links">
        <q-icon name="share" /><span>Relationships</span>
      </button>
    </div>
    <CypherEditor
      ref="codeEditor"
      v-model="store.query"
      :schema="live"
      @run="emit('run')"
      @error="store.error = $event"
    />
    <div class="actions">
      <q-btn
        unelevated
        no-caps
        icon="play_arrow"
        label="Run"
        title="Run statement (Ctrl or Cmd + Enter)"
        :disable="!store.query.trim()"
        :loading="store.busy"
        @click="emit('run')"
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
</template>
<style scoped>
.cn-query .utilities .q-btn {
  background: none;
  color: #405967;
}
.cn-query .utilities [aria-pressed="true"] {
  color: #ab6900;
}
.cn-query > div {
  display: grid;
  text-align: left;
}
.cn-query .q-btn {
  background: #007569;
  color: white;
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
.cn-query .q-icon {
  font-size: 17px;
}
.actions {
  gap: 4px;
}
.actions .q-btn {
  border-radius: 7px;
}
@media (max-width: 700px) {
  .cn-query > .presets {
    display: flex;
    width: 100%;
  }
}
</style>
