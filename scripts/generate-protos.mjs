import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const output = ".generated";
mkdirSync(output, { recursive: true });

function generate(...args) {
  execFileSync("protoc", [...args, "--ts_out=" + output], { stdio: "inherit" });
}

generate(
  "-Icontracts",
  "--include_imports",
  "--descriptor_set_out=.generated/cypher.bin",
  "--ts_opt=generate_dependencies",
  "coordinode/v1/query/cypher.proto",
  "coordinode/v1/query/text.proto",
  "coordinode/v1/health/health.proto",
  "coordinode/v1/admin/cluster.proto",
  "coordinode/v2/graph/schema.proto",
);
generate("-Ibridge", "-Icontracts", "bridge/inspect.proto");
