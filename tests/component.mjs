import assert from "node:assert/strict";
import { accessSync } from "node:fs";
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
      import.meta.resolve("@structured-world/coordinode-browser/style.css"),
    ),
  );
});
