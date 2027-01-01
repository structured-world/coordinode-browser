<script setup lang="ts">
import { computed, ref, watch } from "vue";
const props = defineProps<{
  plan: { text: string; profile: boolean; executionMs?: number | undefined };
  rows: number;
}>();
const collapsed = ref(new Set<number>());
watch(
  () => props.plan,
  () => collapsed.value.clear(),
);
function toggle(i: number) {
  if (!collapsed.value.delete(i)) collapsed.value.add(i);
}
const tree = computed(() => {
  const [header, operators, ...notes] = props.plan.text.trim().split(/\n\s*\n/);
  return {
    metrics: header?.split(/\s*\|\s*|\n/),
    estimate: Number(header?.match(/Estimated rows:\s*([\d.]+)/)?.[1]),
    steps: operators?.split("\n").map((line, i, lines) => {
      const op = line.trimStart();
      const name = op.match(/^\w+/)?.[0] ?? "";
      const next = lines[i + 1];
      const depth = Math.floor((line.length - op.length) / 2);
      const path = /HNSW/i.test(op)
        ? "HNSW"
        : /^TextIndexScan/.test(op)
          ? "Full-text index"
          : /IndexScan|IndexSeek/.test(name)
            ? "Index"
            : /^Vector/.test(name)
              ? "Vector"
              : /^Text/.test(name)
                ? "Text"
                : "";
      const caution = /Cartesian|CrossJoin/.test(name)
        ? "Pairwise expansion"
        : /^NodeScan/.test(name)
          ? "Check scan selectivity"
          : /Sort|Distinct|Aggregate/.test(name)
            ? "Check intermediate size"
            : "";
      return {
        i,
        path,
        caution,
        branch:
          next !== undefined &&
          next.length - next.trimStart().length > depth * 2,
        depth,
        name,
        detail: op.slice(name.length),
      };
    }),
    notes,
  };
});
const steps = computed(() => {
  let hidden: number | undefined;
  return tree.value.steps?.filter((s) => {
    if (hidden !== undefined && s.depth > hidden) return false;
    hidden = collapsed.value.has(s.i) ? s.depth : undefined;
    return true;
  });
});
</script>
<template>
  <section class="plan" aria-label="Execution plan">
    <h2>{{ plan.profile ? "PROFILE" : "EXPLAIN" }}</h2>
    <p v-if="plan.profile && plan.executionMs !== undefined">
      Measured execution · {{ plan.executionMs }} ms · {{ rows }} rows returned
    </p>
    <p v-else-if="!plan.profile">Estimated plan · statement not executed</p>
    <p v-if="plan.profile && Number.isFinite(tree.estimate)">
      Output estimate {{ tree.estimate }} · actual {{ rows }} · difference
      {{ rows - tree.estimate }}
    </p>
    <div class="metrics">
      <span v-for="(metric, index) in tree.metrics" :key="index">{{
        metric
      }}</span>
    </div>
    <ol>
      <li
        v-for="op in steps"
        :key="op.i"
        :class="{ warn: op.caution }"
        :style="{ marginLeft: Math.min(op.depth, 20) * 22 + 'px' }"
      >
        <button
          v-if="op.branch"
          :aria-expanded="!collapsed.has(op.i)"
          :aria-label="'Toggle ' + op.name"
          @click="toggle(op.i)"
        >
          {{ collapsed.has(op.i) ? "▸" : "▾" }}
        </button>
        <b>{{ op.name }}</b>{{ op.detail }}
        <span v-if="op.caution || op.path">{{ op.caution || op.path }}</span>
      </li>
    </ol>
    <pre v-for="(note, index) in tree.notes" :key="index">{{ note }}</pre>
    <details>
      <summary>Original plan</summary>
      <pre>{{ plan.text }}</pre>
    </details>
  </section>
</template>
<style scoped>
.plan {
  padding: 24px;
  flex: 1;
  overflow: auto;
  background: #f6f9fa;
}
li.warn {
  border-left-color: #ac6b16;
}
li span {
  float: right;
  color: #006e64;
  font: 600 12px system-ui;
}
li.warn span {
  color: #965d13;
}
li button {
  border: 0;
  background: #e8f4f3;
  padding: 2px 6px;
  margin-right: 8px;
  cursor: pointer;
}
summary {
  cursor: pointer;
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
