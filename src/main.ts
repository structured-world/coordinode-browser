import { createApp } from "vue";
import { Quasar } from "quasar";
import { createPinia } from "pinia";
import "quasar/dist/quasar.css";
import "@quasar/extras/material-icons/material-icons.css";
import App from "./App.vue";
createApp(App).use(Quasar).use(createPinia()).mount("#app");
