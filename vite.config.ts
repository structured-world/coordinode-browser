import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
export default defineConfig(({ mode }) => ({
  plugins: [vue()],
  resolve: { dedupe: ["vue", "pinia", "quasar"] },
  define:
    mode === "panel"
      ? { "process.env.NODE_ENV": JSON.stringify("production") }
      : {},
  build:
    mode === "panel"
      ? {
          outDir: "dist/panel",
          lib: {
            entry: "src/panel.ts",
            formats: ["es"],
            fileName: () => "panel.js",
            cssFileName: "panel",
          },
          rolldownOptions: { output: { codeSplitting: false } },
        }
      : { outDir: "dist/standalone" },
}));
