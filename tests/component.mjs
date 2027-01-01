import assert from "node:assert/strict";
import { accessSync, readFileSync } from "node:fs";
import { test } from "node:test";
import {
  DevPanel,
  GraphBrowser,
  embedded,
  server,
} from "@structured-world/coordinode-studio";

// Import the installed package before a browser exists, as host build tools do.
test("the component entry exposes both views, adapters and styles", () => {
  assert.equal(typeof DevPanel.setup, "function");
  assert.equal(typeof GraphBrowser.setup, "function");
  assert.equal(typeof embedded, "function");
  assert.equal(typeof server, "function");
  accessSync(
    new URL(
      "language.js",
      import.meta.resolve("@structured-world/coordinode-studio"),
    ),
  );
  accessSync(
    new URL(
      import.meta.resolve("@structured-world/coordinode-studio/style.css"),
    ),
  );
});

// The published manifest is assembled separately and must ship its license.
test("the installed component includes the Apache 2.0 license", () => {
  const entry = import.meta.resolve("@structured-world/coordinode-studio");
  const manifest = JSON.parse(
    readFileSync(new URL("package.json", entry), "utf8"),
  );
  assert.equal(manifest.name, "@structured-world/coordinode-studio");
  assert.equal(
    manifest.repository.url,
    "git+https://github.com/structured-world/coordinode-studio.git",
  );
  const guide = readFileSync(new URL("README.md", entry), "utf8");
  assert.match(guide, /^# CoordiNode Studio\n/);
  assert.ok(guide.includes("npm install " + manifest.name));
  assert.equal(manifest.license, "Apache-2.0");
  const license = readFileSync(new URL("LICENSE", entry), "utf8");
  assert.match(license, /Apache License\s+Version 2\.0, January 2004/);
  assert.match(license, /END OF TERMS AND CONDITIONS/);
});
