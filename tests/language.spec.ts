import { test, expect } from "@playwright/test";
import {
  ListLabelsResponse,
  ListEdgeTypesResponse,
} from "../src/protos/coordinode/v2/graph/schema.js";
import {
  ExecuteCypherRequest,
  ExecuteCypherResponse,
} from "../src/protos/coordinode/v1/query/cypher.js";

test.use({ viewport: { width: 1280, height: 720 } });
test.beforeEach(async ({ page }) => {
  await page.goto("http://127.0.0.1:28181");
});

// Explicit completion must load the CoordiNode catalog in the packaged worker.
test("complete a dialect function, format and jump to a definition", async ({
  page,
}) => {
  const code = page.getByLabel("Cypher", { exact: true });
  await code.fill("match (person) return rec");
  await code.press("End");
  await code.press("Control+Space");
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText(
    "recordVersion",
  );
  await code.fill("match (person) return recordVersion(person)");
  await code.press("Shift+Alt+f");
  await expect
    .poll(() => code.innerText())
    .toContain("MATCH (person)\nRETURN recordVersion(person)");
  await code.press("Control+End");
  await code.press("ArrowLeft");
  await code.press("F12");
  await expect
    .poll(() => page.evaluate(() => window.getSelection()?.toString()))
    .toBe("person");
  await page.keyboard.type("renamed");
  await expect(code).toContainText("MATCH (renamed)");
});

// A local warning must disappear on a valid dialect statement without any server.
test("report an unbound name and accept a CoordiNode command", async ({
  page,
}) => {
  const code = page.getByLabel("Cypher", { exact: true });
  await code.fill("MATCH (n) RETURN badName");
  await expect(code.locator(".cm-lintRange-warning")).toHaveText("badName");
  await code.fill("show sessions");
  await code.press("Shift+Alt+f");
  await expect(code).toHaveText("SHOW SESSIONS");
  await expect(code.locator(".cm-lintRange")).toHaveCount(0);
});

// Exercise binary gRPC-Web decoding, the schema watcher and the real WASM worker.
test("complete contextual aliases and registered procedure outputs", async ({
  page,
}) => {
  function frame(flag: number, payload: Uint8Array) {
    const header = Buffer.alloc(5);
    header[0] = flag;
    header.writeUInt32BE(payload.length, 1);
    return Buffer.concat([header, payload]);
  }
  await page.route("**/catalog/**", async (route) => {
    const request = route.request();
    let message: Uint8Array;
    if (request.url().endsWith("/ListLabels")) {
      message = ListLabelsResponse.toBinary(
        ListLabelsResponse.create({
          labels: [
            { name: "Team", properties: [{ name: "order" }] },
            { name: "Job", properties: [{ name: "status" }] },
          ],
        }),
      );
    } else if (request.url().endsWith("/ListEdgeTypes")) {
      message = ListEdgeTypesResponse.toBinary(ListEdgeTypesResponse.create());
    } else {
      expect(request.url()).toMatch(/\/ExecuteCypher$/);
      const { query } = ExecuteCypherRequest.fromBinary(
        request.postDataBuffer()!.subarray(5),
      );
      const response = ExecuteCypherResponse.create(
        query === "CALL dbms.procedures()"
          ? {
              columns: ["name", "signature", "description"],
              rows: [
                {
                  values: [
                    "app.open",
                    "app.open() :: (ticket :: INTEGER, state :: STRING)",
                    "Open tickets",
                  ].map((stringValue) => ({
                    value: { oneofKind: "stringValue" as const, stringValue },
                  })),
                },
              ],
            }
          : {},
      );
      message = ExecuteCypherResponse.toBinary(response);
    }
    await route.fulfill({
      contentType: "application/grpc-web+proto",
      body: Buffer.concat([
        frame(0, message),
        frame(128, Buffer.from("grpc-status: 0\r\n")),
      ]),
    });
  });
  const ready = page.waitForResponse(
    (r) =>
      r.url().includes("/catalog/") &&
      r.url().endsWith("/ExecuteCypher") &&
      ExecuteCypherRequest.fromBinary(
        r.request().postDataBuffer()!.subarray(5),
      ).query.startsWith("MATCH"),
  );
  await page.getByLabel("Server URL").fill("http://127.0.0.1:28181/catalog");
  await ready;
  const code = page.getByLabel("Cypher", { exact: true });
  const options = page.locator(".cm-tooltip-autocomplete");
  await code.fill("MATCH (return:Team) WITH return AS match RETURN match");
  await code.press("End");
  await code.press(".");
  await expect(options).toContainText("order");
  await expect(options).not.toContainText("status");
  await options.getByRole("option", { name: "order" }).click();
  await expect(code).toContainText("match.`order`");
  await code.fill("CALL app.open() YIELD ");
  await code.press("End");
  await code.press("Control+Space");
  await expect(options).toContainText("ticket");
  await expect(options).toContainText("state");
});
