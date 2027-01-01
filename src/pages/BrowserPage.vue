<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { GraphBrowser, server } from "@/index";
const origin = ref(import.meta.env.VITE_COORDINODE_URL ?? "");
const namespace = ref("default");
const readOnly = ref(false);
const trackWrites = ref(false);
const apiKey = ref("");
const account = ref("");
const login = ref<HTMLDialogElement>();
const loggedIn = ref(false);
function logout() {
  apiKey.value = "";
  account.value = "";
  loggedIn.value = false;
}
watch(origin, logout, { flush: "sync" });
const connection = computed(() =>
  server(origin.value, namespace.value, {
    trackWrites: trackWrites.value,
    ...(loggedIn.value
      ? { apiKey: () => apiKey.value, account: account.value }
      : {}),
  }),
);
const workspace = computed(() => {
  if (!URL.canParse(origin.value)) return "";
  const url = new URL(origin.value);
  return JSON.stringify([
    url.origin,
    url.pathname,
    namespace.value,
    ...(loggedIn.value ? [account.value] : []),
  ]);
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
      <label><input type="checkbox" v-model="readOnly" /> Read only</label>
      <label
        ><input type="checkbox" v-model="trackWrites" /> Track writes</label
      >
      <button @click="loggedIn ? logout() : login?.showModal()">
        {{ loggedIn ? "Disconnect key" : "API key" }}
      </button>
      <dialog ref="login" @cancel="logout">
        <form
          method="dialog"
          @submit.prevent="
            loggedIn = true;
            login?.close();
          "
        >
          <strong>Sign in to {{ origin }}</strong>
          <input
            required
            v-model.trim="account"
            placeholder="Account name"
            aria-label="Account name"
          />
          <input
            required
            type="password"
            v-model="apiKey"
            autocomplete="off"
            placeholder="API key"
            aria-label="API key"
          />
          <p>Use a trusted HTTPS endpoint. Credentials stay in memory.</p>
          <button :disabled="!origin.startsWith('https://') || !account">
            Use key
          </button>
          <button
            type="button"
            @click="
              logout();
              login?.close();
            "
          >
            Cancel
          </button>
        </form>
      </dialog>
    </div>
    <GraphBrowser
      :key="JSON.stringify([origin, namespace, loggedIn])"
      :read-only="readOnly"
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
  overflow: auto;
  white-space: nowrap;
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
.connection button {
  background: #24665f;
  color: white;
  border: 0;
  border-radius: 4px;
  padding: 7px 10px;
  cursor: pointer;
}
dialog {
  border: none;
  border-radius: 12px;
  padding: 24px;
  color: #234854;
  max-width: 92vw;
  white-space: normal;
}
dialog input {
  display: block;
  width: 100%;
  margin: 12px 0;
}
dialog::backdrop {
  background: #112e3aaa;
}
input:not([type="checkbox"]) {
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
