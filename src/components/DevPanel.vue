<script setup lang="ts">
import { QBtn, QDialog, QCard } from "quasar";
import { ref } from "vue";
import GraphBrowser from "./GraphBrowser.vue";
import { embedded } from "../services/embedded";
defineProps<{ host: string }>();
const open = ref(false);
const connection = embedded();
</script>
<template>
  <q-btn
    style="
      position: fixed;
      right: 18px;
      bottom: 18px;
      z-index: 1999;
      background: #123645;
      color: white;
    "
    round
    icon="hub"
    title="Inspect graph"
    aria-label="Inspect graph"
    @click="open = true"
  />
  <q-dialog v-model="open" maximized>
    <q-card
      ><GraphBrowser
        :source="host + ' · embedded · test edits bypass app rules'"
        :workspace="host"
        v-bind="connection"
        ><q-btn
          flat
          dense
          icon="close"
          aria-label="Close browser"
          @click="open = false" /></GraphBrowser
    ></q-card>
  </q-dialog>
</template>
