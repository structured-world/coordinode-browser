import assert from "node:assert/strict";
import { accessSync, readFileSync } from "node:fs";
import { test } from "node:test";
import {
  DevPanel,
  GraphBrowser,
  embedded,
  server,
} from "@structured-world/coordinode-browser";

// Import the installed package before a browser exists, as host build tools do.
test("the component entry exposes both views, adapters and styles", () => {
  assert.equal(typeof DevPanel.setup, "function");
  assert.equal(typeof GraphBrowser.setup, "function");
  assert.equal(typeof embedded, "function");
  assert.equal(typeof server, "function");
  accessSync(
    new URL(
      "language.js",
      import.meta.resolve("@structured-world/coordinode-browser"),
    ),
  );
  accessSync(
    new URL(
      import.meta.resolve("@structured-world/coordinode-browser/style.css"),
    ),
  );
});

// The published manifest is assembled separately and must ship its license.
test("the installed component includes the Apache 2.0 license", () => {
  const entry = import.meta.resolve("@structured-world/coordinode-browser");
  const manifest = JSON.parse(
    readFileSync(new URL("package.json", entry), "utf8"),
  );
  assert.equal(manifest.license, "Apache-2.0");
  const license = readFileSync(new URL("LICENSE", entry), "utf8");
  assert.match(license, /Apache License\s+Version 2\.0, January 2004/);
  assert.match(license, /END OF TERMS AND CONDITIONS/);
});
