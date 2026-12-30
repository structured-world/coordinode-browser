<script setup lang="ts">
import { QBtn, QMenu, QIcon, ClosePopup as vClosePopup } from "quasar";
import { colors, type Appearance, type groups } from "../../graph/appearance";
defineProps<{
  types: ReturnType<typeof groups>;
  styles: Map<string, Appearance>;
  muted: Set<string>;
}>();
defineEmits<{ reset: [string]; toggle: [string] }>();
</script>
<template>
  <div class="cn-legend">
    <button
      v-for="group in types"
      :key="group.key"
      :class="{ muted: muted.has(group.key) }"
      :aria-label="
        'Style ' + (group.edge ? 'relationship ' : 'node ') + group.kind
      "
      :style="{ '--ink': styles.get(group.key)!.color }"
    >
      <q-icon
        :name="group.edge ? 'trending_flat' : 'lens'"
        :size="group.edge ? '19px' : '11px'"
      />
      {{ group.kind }} <span>{{ group.count }}</span><q-icon
        name="expand_more"
        size="15px"
      />
      <q-menu :offset="[0, 6]" class="cn-style-menu">
        <template v-for="style in [styles.get(group.key)!]" :key="group.key">
          <header>
            <strong>{{ group.kind }}</strong><q-btn
              icon="close"
              size="sm"
              dense
              flat
              round
              aria-label="Close style"
              v-close-popup
            />
          </header>
          <q-btn
            size="sm"
            dense
            flat
            no-caps
            :icon="muted.has(group.key) ? 'visibility' : 'visibility_off'"
            :label="muted.has(group.key) ? 'Show type' : 'Hide type'"
            @click="$emit('toggle', group.key)"
          />
          <label
            >Caption field<select
              v-model="style.caption"
              aria-label="Caption field"
            >
              <option value="auto">Automatic</option>
              <option value="type">
                {{ group.edge ? "Relationship type" : "Label" }}
              </option>
              <option v-if="!group.edge" value="id">Node ID</option>
              <option value="hidden">No caption</option>
              <optgroup label="Properties">
                <option
                  v-for="field in [...group.fields].sort()"
                  :key="field"
                  :value="'field:' + field"
                >
                  {{ field }}
                </option>
              </optgroup>
            </select></label
          >
          <div class="swatches">
            <button
              v-for="color in colors"
              :key="color"
              :style="{ background: color }"
              :aria-label="'Color ' + color"
              :aria-pressed="color === style.color"
              @click="style.color = color"
            >
              <q-icon v-if="color === style.color" name="check" />
            </button>
          </div>
          <label
            >{{ group.edge ? "Line width" : "Node diameter" }}
            <span>{{ style.size }} px</span>
            <input
              v-model.number="style.size"
              type="range"
              :min="group.edge ? 1 : 24"
              :max="group.edge ? 8 : 80"
          /></label>
          <q-btn
            flat
            no-caps
            dense
            icon="restart_alt"
            label="Reset style"
            @click="$emit('reset', group.key)"
          />
        </template>
      </q-menu>
    </button>
  </div>
</template>
<style scoped>
.cn-legend .muted {
  text-decoration: line-through;
  opacity: 0.65;
}
.cn-legend {
  display: flex;
  flex-wrap: wrap;
  max-height: 108px;
  gap: 5px;
  align-items: center;
  overflow: auto;
  flex: none;
  border-bottom: var(--line);
  padding: 7px 14px;
}
.cn-legend button {
  display: flex;
  align-items: center;
  gap: 4px;
  border: 1px solid color-mix(in srgb, var(--ink) 24%, white);
  border-radius: 16px;
  background: color-mix(in srgb, var(--ink) 7%, white);
  color: #243d4a;
  cursor: pointer;
  white-space: nowrap;
  font: 600 12px system-ui;
  padding: 4px 7px;
}
.cn-legend button:hover {
  border-color: var(--ink);
}
.cn-legend i {
  color: var(--ink);
}
.cn-legend span {
  font-weight: 500;
  color: #556976;
}
</style>
<style>
.cn-style-menu {
  width: 265px;
  padding: 14px 18px;
  font: 13px system-ui;
  color: #1c3443;
}
.cn-style-menu header,
.cn-style-menu .swatches {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 15px;
  overflow-wrap: anywhere;
}
.cn-style-menu label {
  display: block;
  color: #506572;
}
.cn-style-menu label span {
  float: right;
}
.cn-style-menu select,
.cn-style-menu input {
  display: block;
  width: 100%;
  margin: 6px 0 15px;
  accent-color: #007569;
}
.cn-style-menu select {
  padding: 7px;
  border: 1px solid #d5dfe2;
  border-radius: 4px;
  background: white;
  color: #1c3443;
}
.cn-style-menu .swatches button {
  padding: 0;
  border: 0;
  border-radius: 50%;
  height: 22px;
  width: 22px;
  color: white;
  cursor: pointer;
}
</style>
