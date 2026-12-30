<script setup lang="ts">
import { computed, ref } from "vue";
import { server } from "./server";
import Explorer from "./Explorer.vue";
const origin = ref(import.meta.env.VITE_COORDINODE_URL ?? "");
const namespace = ref("default");
const connection = computed(() => server(origin.value, namespace.value));
const workspace = computed(() => {
  if (!URL.canParse(origin.value)) return "";
  const url = new URL(origin.value);
  return JSON.stringify([url.origin, url.pathname, namespace.value]);
});
</script>
<template>
  <Explorer
    style="height: 100dvh"
    :key="JSON.stringify([origin, namespace])"
    source="CoordiNode · gRPC-Web"
    :workspace="workspace"
    v-bind="connection"
  >
    <input
      aria-label="Server URL"
      type="url"
      v-model.trim="origin"
      placeholder="gRPC-Web URL"
    />
    <input
      aria-label="Namespace"
      v-model.trim="namespace"
      placeholder="Namespace"
      style="width: 118px"
    />
  </Explorer>
</template>
<style scoped>
input {
  border: 1px solid #496069;
  border-radius: 4px;
  padding: 6px 9px;
  background: #1f3c49;
  color: white;
  font: 13px monospace;
  max-width: 65vw;
}
input::placeholder {
  color: #bacbd2;
}
</style>
