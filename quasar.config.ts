import { defineConfig } from "#q-app";

export default defineConfig(() => ({
  css: ["app.scss"],
  extras: ["material-icons"],
  build: {
    typescript: { strict: true, vueShim: true },
    vueRouterMode: "hash",
    env: { clientPrefix: "VITE_COORDINODE_URL" },
  },
  devServer: { open: false },
}));
