import { createApp } from "vue";
import { createPinia } from "pinia";
import { Quasar } from "quasar";
import DevPanel from "../components/DevPanel.vue";

// A separate mount keeps the host router, plugins and application store intact.
const entry = document.querySelector<HTMLScriptElement>(
  "script[data-graph-host]",
);
if (entry) {
  const root = document.body.appendChild(document.createElement("div"));
  createApp(DevPanel, { host: entry.dataset.graphHost })
    .use(Quasar)
    .use(createPinia())
    .mount(root);
}
