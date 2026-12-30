import { test, expect, type Page } from "@playwright/test";

// Each keystroke changes the connection, but the active field must keep focus.
test("standalone accepts typed connection details", async ({ page }) => {
  await page.goto("http://127.0.0.1:28181");
  const server = page.getByLabel("Server URL"),
    ns = page.getByLabel("Namespace");
  await server.clear();
  await server.pressSequentially("http://127.0.0.1:27481");
  await expect(server).toBeFocused();
  await expect(server).toHaveValue("http://127.0.0.1:27481");
  await ns.clear();
  await ns.pressSequentially("default");
  await expect(ns).toBeFocused();
  await expect(ns).toHaveValue("default");
  await expect(
    page.locator("nav").getByText("Project", { exact: true }),
  ).toBeVisible();
});

// Query the test server seeded with two incoming edges. Expansion must merge both.
test("standalone uses the server and selected namespace", async ({ page }) => {
  await page.goto("http://127.0.0.1:28181");
  await page.getByLabel("Server URL").fill("http://127.0.0.1:27481");
  await expect(
    page.locator("nav").getByText("Project", { exact: true }),
  ).toBeVisible();
  await expect(
    page.locator("nav").getByText("OWNS", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Cypher").fill("MATCH (n:Project) RETURN n LIMIT 1");
  await page.getByLabel("Cypher").press("Control+Enter");
  await page.locator("aside button").filter({ hasText: "Atlas" }).click();
  await page.getByText("Expand neighbors").click();
  await expect(page.locator(".cn-tabs")).toContainText("3 nodes · 2 edges");
  // A plan starts with the canvas hidden. The layout must still leave room for arrows.
  await page
    .getByLabel("Cypher")
    .fill("PROFILE MATCH p = (a:Person)-[r]->(b:Project) RETURN p, a, r, b");
  await page.getByLabel("Cypher").press("Control+Enter");
  await expect(page.locator(".plan")).toContainText("Measured execution");
  await page.locator(".cn-tabs").getByText("graph", { exact: true }).click();
  const dl = page.waitForEvent("download");
  await page.getByRole("link", { name: "SVG" }).click();
  const { readFile } = await import("node:fs/promises");
  const svg = await readFile(await (await dl).path(), "utf8");
  const positions = await page.evaluate(
    (text) =>
      Array.from(
        new DOMParser()
          .parseFromString(text, "image/svg+xml")
          .querySelectorAll("text"),
      )
        .filter((t) => ["Sam", "Ada", "Atlas"].includes(t.textContent!))
        .map((t) => [Number(t.getAttribute("x")), Number(t.getAttribute("y"))]),
    svg,
  );
  expect(positions).toHaveLength(3);
  for (const [i, a] of positions.entries())
    for (const b of positions.slice(i + 1))
      expect(Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!)).toBeGreaterThan(170);
  await page.getByLabel("Namespace").fill("missing");
  await expect(page.locator(".cn-tabs")).toContainText("0 nodes · 0 edges");
  const missing = page.waitForRequest(
    (r) =>
      r.url().endsWith("/coordinode.v1.query.CypherService/ExecuteCypher") &&
      r.method() === "POST",
  );
  await page.getByLabel("Cypher").press("Control+Enter");
  expect((await missing).headers()["x-coordinode-namespace"]).toBe("missing");
  await expect(page.getByRole("alert")).toBeVisible();
});

async function openProject(page: Page) {
  await page.goto("http://127.0.0.1:28181");
  await page.getByLabel("Server URL").fill("http://127.0.0.1:27481");
  await page.getByLabel("Cypher").fill("MATCH (n:Project) RETURN n LIMIT 1");
  const call = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" &&
      r.url().endsWith("/coordinode.v1.query.CypherService/ExecuteCypher"),
  );
  await page.getByLabel("Cypher").press("Control+Enter");
  expect((await call).headers()["content-type"]).toContain(
    "application/grpc-web+proto",
  );
  await page.locator("aside button").filter({ hasText: "Project" }).click();
  await page.getByRole("button", { name: "Edit properties" }).click();
  await page.getByRole("textbox", { name: "name", exact: true }).waitFor();
}

// Two live editors change different fields. The stale editor must reconcile the entire node.
test("standalone protects edits across tabs and preserves the draft", async ({
  page,
  context,
}) => {
  const other = await context.newPage();
  await openProject(page);
  await openProject(other);
  const name = page.getByRole("textbox", { name: "name", exact: true });
  const count = other.getByRole("textbox", { name: "count", exact: true });
  const save = (tab: Page) =>
    tab.getByRole("button", { name: "Save changes" }).click();
  await expect(count).toHaveValue("9007199254740993");
  await count.fill("9223372036854775808");
  await save(other);
  await expect(other.getByRole("alert")).toHaveText(
    "count requires a signed 64-bit integer",
  );
  await count.fill("9007199254740994");
  await name.fill("Atlas 'β' $patch");
  await save(page);
  await expect(page.locator("aside h2")).toHaveText("Atlas 'β' $patch");
  await save(other);
  await expect(other.getByRole("alert")).toHaveText(
    "Node changed or was removed. Reload to compare before saving.",
  );
  await expect(count).toHaveValue("9007199254740994");
  await other.getByRole("button", { name: "Reload" }).click();
  await expect(count).toHaveValue("9007199254740993");
  await expect(
    other.getByRole("textbox", { name: "name", exact: true }),
  ).toHaveValue("Atlas 'β' $patch");
  await other.getByRole("button", { name: "Use draft" }).click();
  await other.getByRole("textbox", { name: "ratio", exact: true }).fill("2.25");
  await other
    .getByRole("textbox", { name: "observed", exact: true })
    .fill("1789000000000001");
  await other.getByRole("combobox", { name: "ok", exact: true }).click();
  await other.getByRole("option", { name: "false" }).click();
  await save(other);
  await expect(
    other.locator("aside dd").getByText("9007199254740994", { exact: true }),
  ).toBeVisible();
  await openProject(page);
  await expect(name).toHaveValue("Atlas 'β' $patch");
  await expect(
    page.getByRole("textbox", { name: "count", exact: true }),
  ).toHaveValue("9007199254740994");
  await expect(
    page.getByRole("textbox", { name: "ratio", exact: true }),
  ).toHaveValue("2.25");
  await expect(
    page.getByRole("textbox", { name: "observed", exact: true }),
  ).toHaveValue("1789000000000001");
  await expect(
    page.getByRole("combobox", { name: "ok", exact: true }),
  ).toHaveValue("false");
  await name.fill("Atlas");
  await page.getByRole("textbox", { name: "ratio", exact: true }).fill("1.75");
  await page
    .getByRole("textbox", { name: "observed", exact: true })
    .fill("1789000000000000");
  await page.getByRole("combobox", { name: "ok", exact: true }).click();
  await page.getByRole("option", { name: "true" }).click();
  await page
    .getByRole("textbox", { name: "count", exact: true })
    .fill("9007199254740993");
  await save(page);
  await expect(page.locator("aside h2")).toHaveText("Atlas");
});
