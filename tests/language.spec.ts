import { test, expect, type Page } from "@playwright/test";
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

async function connectCatalog(page: Page) {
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
          : query.includes(" = $value")
            ? {
                columns: ["n"],
                rows: Array.from({ length: 50 }, (_, index) => ({
                  values: [{ value: { oneofKind: "intValue" as const, intValue: BigInt(index + 1) } }],
                })),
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
}

// Reusing a previous owner's cursor would skip matching nodes under the new filter.
test("keep the Find cursor only for the original binding", async ({ page }) => {
  await connectCatalog(page);
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Find");
  await page.getByLabel("Find property").fill("owner");
  await page.getByLabel("Match value").fill("A");
  await click("Find nodes");
  const next = page.getByRole("button", { name: "Next 50 →" });
  await expect(next).toBeVisible();
  await click("Parameters 1");
  await page.getByLabel("$value", { exact: true }).fill("B");
  await click("Apply");
  await expect(next).toHaveCount(0);
  await click("Parameters 1");
  await page.getByLabel("$value", { exact: true }).fill("A");
  await click("Apply");
  await expect(next).toBeVisible();
});

// Exercise binary gRPC-Web decoding, the schema watcher and the real WASM worker.
test("complete contextual aliases and registered procedure outputs", async ({
  page,
}) => {
  await connectCatalog(page);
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
