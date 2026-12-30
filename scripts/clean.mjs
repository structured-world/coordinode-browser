import { rmSync } from "node:fs";

for (const path of [
  "dist",
  "test-results",
  ".generated",
  "src/protos",
  ".quasar",
]) {
  rmSync(path, { recursive: true, force: true });
}
