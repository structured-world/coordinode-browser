import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

export default defineConfig(({ mode }) => {
  if (mode !== "panel" && mode !== "component")
    throw new Error("Choose panel or component mode");
  const panel = mode === "panel";
  const name = panel ? "panel" : "index";
  return {
    base: "./",
    plugins: [vue()],
    worker: {
      format: "es",
      rolldownOptions: {
        output: { entryFileNames: "language.js", codeSplitting: false },
      },
    },
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
      outDir: panel ? "dist/panel" : "dist/component",
      license: panel ? false : { fileName: "THIRD-PARTY-NOTICES.md" },
      lib: {
        entry: panel ? "src/entries/panel.ts" : "src/index.ts",
        formats: ["es"],
        fileName: () => name + ".js",
        cssFileName: name,
      },
      rolldownOptions: panel
        ? { output: { codeSplitting: false } }
        : {
            external: [
              "vue",
              "pinia",
              "quasar",
              "cytoscape",
              "cytoscape-svg",
              /^@protobuf-ts\//,
            ],
          },
    },
  };
});
