import { cpSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { relative, sep } from "node:path";
import ts from "typescript";
const { name, version, description, repository, dependencies } = JSON.parse(
  readFileSync("package.json", "utf8"),
);
const output = "dist/component";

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
  description,
  repository,
  type: "module",
  main: "./index.js",
  types: "./types/index.d.ts",
  files: ["*.js", "*.css", ...declarations],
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
    Object.entries(dependencies).filter(([dep]) =>
      dep.startsWith("@protobuf-ts/"),
    ),
  ),
};
writeFileSync(
  output + "/package.json",
  JSON.stringify(manifest, null, 2) + "\n",
);
