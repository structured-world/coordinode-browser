<script setup lang="ts">
import { computed, ref } from "vue";
import { GraphBrowser, server } from "@/index";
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
  <q-page class="browser-page">
    <div class="connection">
      <label for="endpoint">Server</label>
      <input
        id="endpoint"
        aria-label="Server URL"
        type="url"
        v-model.trim="origin"
        placeholder="gRPC-Web URL"
      />
      <label for="namespace">Namespace</label>
      <input
        id="namespace"
        aria-label="Namespace"
        v-model.trim="namespace"
        placeholder="Namespace"
        style="width: 118px"
      />
    </div>
    <GraphBrowser
      :key="JSON.stringify([origin, namespace])"
      source="CoordiNode · gRPC-Web"
      :workspace="workspace"
      v-bind="connection"
    />
  </q-page>
</template>
<style scoped>
.browser-page {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  grid-template-columns: minmax(0, 1fr);
  height: 100dvh;
}
.connection {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 16px;
  font: 600 12px system-ui;
  color: #c9e6e2;
  background: #102a38;
  border-bottom: 1px solid #33515f;
}
#endpoint {
  flex: 1;
  max-width: 540px;
}
@media (max-width: 540px) {
  .connection label {
    display: none;
  }
}
input {
  min-width: 0;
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
