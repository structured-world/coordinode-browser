import { cpSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { relative, sep } from "node:path";
import ts from "typescript";
const {
  name,
  productName,
  version,
  license,
  description,
  homepage,
  repository,
  dependencies,
} = JSON.parse(readFileSync("package.json", "utf8"));
const output = "dist/component";
cpSync("LICENSE", output + "/LICENSE");
// Vite collects notices for the main bundle separately from the language worker.
const notices = output + "/THIRD-PARTY-NOTICES.md";
const languageNotice = new URL(
  import.meta.resolve("@structured-world/coordinode-cypher/NOTICE"),
);
writeFileSync(
  notices,
  readFileSync(notices, "utf8") + "\n\n" + readFileSync(languageNotice, "utf8"),
);

// Keep the npm instructions focused on consuming the component.
const guide = readFileSync("README.md", "utf8")
  .split(/^## /m)
  .find((section) => section.startsWith("Install in another Quasar app\n"));
if (!guide) throw new Error("Missing component installation guide");
writeFileSync(
  output + "/README.md",
  `# ${productName}\n\n${description}.\n\n## ${guide.trimEnd()}\n\n[Full documentation and screenshots](${homepage})\n`,
);

// The generated clients already have declarations, so vue-tsc does not emit them.
cpSync("src/protos", output + "/types/protos", {
  recursive: true,
  filter: (file) => file.endsWith(".d.ts") || statSync(file).isDirectory(),
});

// Publish only declarations reachable from the component API.
const program = ts.createProgram([output + "/types/index.d.ts"], {
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  noLib: true,
  types: [],
});
const declarations = program
  .getSourceFiles()
  .map((file) => relative(output, file.fileName).split(sep).join("/"))
  .filter((file) => file.startsWith("types/"));

const manifest = {
  name,
  version,
  license,
  description,
  homepage,
  repository,
  type: "module",
  main: "./index.js",
  types: "./types/index.d.ts",
  files: ["*.js", "*.css", "THIRD-PARTY-NOTICES.md", ...declarations],
  exports: {
    ".": { types: "./types/index.d.ts", import: "./index.js" },
    "./style.css": "./index.css",
  },
  sideEffects: ["*.css"],
  peerDependencies: {
    vue: "^3.5.0",
    quasar: "^2.18.6",
    pinia: "^3.0.4 || ^4.0.0",
  },
  dependencies: Object.fromEntries(
    Object.entries(dependencies).filter(
      ([dep]) =>
        dep.startsWith("@protobuf-ts/") ||
        dep === "cytoscape" ||
        dep === "cytoscape-svg",
    ),
  ),
};
writeFileSync(
  output + "/package.json",
  JSON.stringify(manifest, null, 2) + "\n",
);
