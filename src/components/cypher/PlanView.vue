<script setup lang="ts">
import { computed } from "vue";
const props = defineProps<{
  plan: { text: string; profile: boolean; executionMs?: number | undefined };
  rows: number;
}>();
const tree = computed(() => {
  const [header, operators, ...notes] = props.plan.text.trim().split(/\n\s*\n/);
  return {
    metrics: header?.split(/\s*\|\s*|\n/),
    steps: operators?.split("\n").map((line) => {
      const op = line.trimStart();
      const name = op.match(/^\w+/)?.[0] ?? "";
      return {
        depth: (line.length - op.length) / 2,
        name,
        detail: op.slice(name.length),
      };
    }),
    notes,
  };
});
</script>
<template>
  <section class="plan" aria-label="Execution plan">
    <h2>{{ plan.profile ? "PROFILE" : "EXPLAIN" }}</h2>
    <p v-if="plan.profile && plan.executionMs !== undefined">
      Measured execution · {{ plan.executionMs }} ms · {{ rows }} rows returned
    </p>
    <p v-else-if="!plan.profile">Estimated plan · statement not executed</p>
    <div class="metrics">
      <span v-for="(metric, index) in tree.metrics" :key="index">{{
        metric
      }}</span>
    </div>
    <ol>
      <li
        v-for="(op, i) in tree.steps"
        :key="i"
        :style="{ marginLeft: Math.min(op.depth, 20) * 22 + 'px' }"
      >
        <b>{{ op.name }}</b
        >{{ op.detail }}
      </li>
    </ol>
    <pre v-for="(note, index) in tree.notes" :key="index">{{ note }}</pre>
  </section>
</template>
<style scoped>
.plan {
  padding: 24px;
  flex: 1;
  overflow: auto;
  background: #f6f9fa;
}
h2 {
  font: 650 17px system-ui;
  margin: 0 0 10px;
}
.metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  color: #496675;
}
ol {
  list-style: none;
  padding: 0;
}
li {
  border: 1px solid #d5e0e3;
  border-left: 4px solid #078579;
  border-radius: 6px;
  margin-bottom: 10px;
  padding: 12px;
  background: white;
  font: 13px/1.5 monospace;
  overflow-wrap: anywhere;
  position: relative;
}
li + li:before {
  content: "";
  position: absolute;
  top: -11px;
  height: 10px;
  border-left: 1px solid #77909b;
}
b {
  color: #00695c;
  margin-right: 8px;
}
pre {
  white-space: pre-wrap;
}
</style>
