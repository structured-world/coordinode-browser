import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const embedded = process.env.BROWSER_TEST_EMBEDDED;
const targets: [string, string][] = [["standalone", "http://127.0.0.1:28181"]];
if (embedded) targets.push(["embedded", embedded]);
for (const [host, url] of targets) {
  const open = async (p: Page) => {
    await p.goto(url);
    if (host === "standalone")
      await p.getByLabel("Server URL").fill("http://127.0.0.1:27481");
    else await p.getByLabel("Inspect graph", { exact: true }).click();
    await p.locator("nav summary").first().waitFor();
  };
  const run = async (p: Page, text: string) => {
    const code = p.getByLabel("Cypher");
    await code.fill(text);
    await code.press("Control+Enter");
    await expect(
      p.locator(".cn-tabs .metrics").or(p.locator(".cn-browser [role=alert]")),
    ).toBeVisible();
    await expect(p.locator(".cn-browser [role=alert]")).toHaveCount(0);
  };
  const select = (p: Page, name: string) =>
    p
      .locator(".cn-browser aside button span")
      .filter({ hasText: new RegExp("^" + name + "$") })
      .click();
  const unique = () => "Probe" + crypto.randomUUID().replaceAll("-", "");

  // Labels visited separately must remain visually distinct when later shown together.
  test(
    host + " distinguishes labels across query changes",
    async ({ page: p }) => {
      await open(p);
      const a = unique(),
        b = unique();
      const color = (label: string) =>
        p
          .getByLabel("Style node " + label)
          .evaluate((el) =>
            getComputedStyle(el).getPropertyValue("--ink").trim(),
          );
      await run(
        p,
        "CREATE (a:" +
          a +
          " {name:'Root'}),(b:" +
          b +
          " {name:'Leaf'}),(a)-[:HAS_LEAF]->(b) RETURN a",
      );
      const first = await color(a);
      await run(p, "MATCH (b:" + b + ") RETURN b");
      const second = await color(b);
      await run(p, "MATCH (a:" + a + ")-[r]->(b) RETURN a, r, b");
      expect(await color(a)).toBe(first);
      expect(await color(b)).toBe(second);
      expect(first).not.toBe(second);
    },
  );

  // Sorting, filtering and jumping to a node must refer to the same result row.
  test(host + " sorts and opens filtered table rows", async ({ page: p }) => {
    await open(p);
    await run(
      p,
      "UNWIND ['Point 20','Point 3','Point 11'] AS k CREATE (n:" +
        unique() +
        " {name:k}) RETURN n",
    );
    const panel = p.locator(".cn-browser");
    await panel.locator(".cn-tabs").getByText("table", { exact: true }).click();
    const col = panel.locator(".cn-table th").filter({ hasText: "n.name" });
    await col.getByRole("button").click();
    const rows = panel.locator(".cn-table tbody tr");
    await expect(
      rows.first().getByText("Point 3", { exact: true }),
    ).toBeVisible();
    await panel.getByLabel("Filter rows").fill("Point 11");
    await expect(rows).toHaveCount(1);
    await rows.getByRole("button").first().click();
    await expect(panel.locator("aside h2")).toHaveText("Point 11");
  });

  // A real zoom must change group membership without changing the saved result.
  test(
    host + " groups nearby nodes and drills back into both projections",
    async ({ page: p }) => {
      await open(p);
      const label = unique();
      await run(
        p,
        "UNWIND range(1,24) AS i CREATE (a:" +
          label +
          " {name: toString(i), team: i % 4}) RETURN a",
      );
      const panel = p.locator(".cn-browser");
      await expect(panel.locator(".cn-tabs")).toContainText("24 nodes");
      await panel.getByLabel("Color by").selectOption("team");
      await expect(panel.locator(".facets button")).toHaveCount(4);
      await panel.locator(".facets button").first().click();
      await expect(panel.locator("aside button")).toHaveCount(6);
      await expect(panel.locator(".cn-tabs")).toContainText(
        "6 of 24 nodes · 0 of 0 edges",
      );
      await panel.getByText("Show all", { exact: true }).click();
      await expect(panel.locator(".cn-tabs")).toContainText(
        "24 nodes · 0 edges",
      );
      for (const mode of ["2D", "3D"]) {
        await panel.getByText(mode, { exact: true }).click();
        if (mode === "3D")
          await expect(panel.locator(".space canvas")).toBeVisible();
        const zoom = panel.getByLabel("Zoom out");
        for (let i = 0; i < 5; i++) await zoom.click();
        await expect(panel.locator(".group-info")).toBeVisible();
        if (mode === "3D") {
          const group = panel.locator(".space .cluster").first();
          await expect(group).toBeVisible();
          const download = p.waitForEvent("download");
          await panel.getByRole("link", { name: "SVG", exact: true }).click();
          const svg = await readFile(await (await download).path(), "utf8");
          expect(svg).toContain("radialGradient");
          const png = p.waitForEvent("download");
          await panel
            .getByRole("link", { name: "Export PNG", exact: true })
            .click();
          expect(
            (await readFile(await (await png).path()))
              .subarray(1, 4)
              .toString(),
          ).toBe("PNG");
          const sizes = await panel
            .locator(".space .cluster")
            .allTextContents();
          await group.click();
          await expect
            .poll(() => panel.locator(".space .cluster").allTextContents())
            .not.toEqual(sizes);
        }
        for (let i = 0; i < 6; i++)
          await panel.getByLabel("Zoom in", { exact: true }).click();
        await panel.getByLabel("Group close nodes").selectOption("0");
        await expect(panel.locator(".group-info")).toHaveCount(0);
        await expect(panel.locator("aside button")).toHaveCount(24);
        if (mode === "3D") {
          await expect(panel.locator(".space button")).toHaveCount(24);
          await panel.getByLabel("Fit graph").click();
          const ball = panel.locator(".space button").last();
          const name = await ball.getAttribute("aria-label");
          await ball.click();
          await expect(panel.locator("aside h2")).toHaveText(name!);
        }
        await panel.getByLabel("Group close nodes").selectOption("42");
      }
      // Replacing a graph while in 3D must still lay out the 2D result.
      await run(p, "MATCH (n:" + label + ") RETURN n LIMIT 2");
      await panel.getByText("2D", { exact: true }).click();
      await expect(panel.locator(".cn-tabs")).toContainText(
        "2 nodes · 0 edges",
      );
      await expect(panel.locator(".group-info")).toHaveCount(0);
    },
  );

  // Fit and drill-down must show the entire filtered pair without a camera adjustment.
  test(
    host + " frames both names in a filtered 3D pair",
    async ({ page: p }) => {
      await p.setViewportSize({ width: 1280, height: 720 });
      await open(p);
      const label = unique();
      await run(
        p,
        `CREATE (a:${label} {name:'North', team:'Ice'}),(b:${label} {name:'South', team:'Ice'}),(c:${label} {name:'East', team:'Sun'}) RETURN a,b,c`,
      );
      const panel = p.locator(".cn-browser");
      await panel.getByLabel("Color by").selectOption("team");
      await panel.locator(".facets button").filter({ hasText: "Ice" }).click();
      await panel.getByText("3D", { exact: true }).click();
      const view = panel.locator(".space");
      const check = async () => {
        await expect
          .poll(async () =>
            (await view.locator(".nameplate text").allTextContents()).sort(),
          )
          .toEqual(["North", "South"]);
        const clear = await view.evaluate((el) => {
          const area = el.getBoundingClientRect();
          const cards = [...el.querySelectorAll(".nameplate rect")].map((r) =>
            r.getBoundingClientRect(),
          );
          const balls = [...el.querySelectorAll("button")].map((b) =>
            b.getBoundingClientRect(),
          );
          return cards.every(
            (c) =>
              c.left >= area.left &&
              c.right <= area.right &&
              c.top >= area.top &&
              c.bottom <= area.bottom &&
              [...balls, ...cards].every(
                (b) =>
                  b === c ||
                  c.right < b.left ||
                  b.right < c.left ||
                  c.bottom < b.top ||
                  b.bottom < c.top,
              ),
          );
        });
        expect(clear).toBe(true);
      };
      await check();
      await panel.getByLabel("Fit graph").click();
      await check();
      const group = view.locator(".cluster");
      for (let i = 0; i < 14 && !(await group.count()); i++)
        await panel.getByLabel("Zoom out").click();
      await group.click();
      await check();

      // Muting the final type must also clear the old clickable scene.
      await panel.getByLabel("Style node " + label).click();
      await p.getByText("Hide type", { exact: true }).click();
      await expect(panel.locator(".cn-tabs")).toContainText("0 of 3 nodes");
      await expect(view.locator("button, .nameplate, g path")).toHaveCount(0);
      await p.getByText("Show type", { exact: true }).click();
      await check();
    },
  );

  // A virtual edge must navigate to its source, never to the relationship editor.
  test(
    host + " builds a link pattern and inspects facts",
    async ({ page: p }) => {
      await open(p);
      const label = unique(),
        first = unique(),
        second = unique();
      await run(
        p,
        "CREATE (a:" +
          label +
          " {name:'Core'}),(v:" +
          label +
          " {route:'Blue'}),(b:" +
          label +
          " {name:'Peak'}),(a)-[:" +
          first +
          "]->(v),(v)-[:" +
          second +
          "]->(b)",
      );
      await p.getByText("Build query", { exact: true }).click();
      const form = p.locator(".builder");
      await form.getByText("Link record").click();
      await form.getByLabel("First relationship").fill(first);
      await form.getByLabel("Second relationship").fill(second);
      await form.getByLabel("Link caption field").fill("route");
      await form.getByLabel("Start property").fill("name");
      await form.getByLabel("Condition").selectOption("equals");
      await form.getByLabel("Filter value").fill("Core");
      await form.getByText("Explore", { exact: true }).click();
      const panel = p.locator(".cn-browser");
      await expect(panel.locator(".cn-tabs")).toContainText("2 nodes · 1 edge");
      // The named link must use its legend color in both renderers.
      const linkStyle = panel.getByLabel("Style relationship route Blue");
      await linkStyle.click();
      const swatch = p
        .locator('.cn-style-menu .swatches button[aria-pressed="false"]')
        .first();
      const color = await swatch.evaluate(
        (el) => getComputedStyle(el).backgroundColor,
      );
      await swatch.click();
      await p.getByLabel("Close style").click();
      await expect(linkStyle.locator("i").first()).toHaveCSS("color", color);
      await panel.getByText("3D", { exact: true }).click();
      await expect(panel.locator(".space g path")).toHaveCSS("stroke", color);
      await panel.getByText("2D", { exact: true }).click();
      const download = p.waitForEvent("download");
      await panel.getByRole("link", { name: "SVG", exact: true }).click();
      const svg = await readFile(await (await download).path(), "utf8");
      const stroke = await p.evaluate((text) => {
        const doc = new DOMParser().parseFromString(text, "image/svg+xml");
        return doc
          .querySelector("path[stroke-dasharray]")
          ?.getAttribute("stroke");
      }, svg);
      expect(stroke).toBe(color.replaceAll(" ", ""));
      await panel.getByText("facts", { exact: true }).click();
      await panel.getByLabel("Filter facts").fill("route Blue");
      await panel.locator(".facts td:nth-child(2) button").click();
      await expect(panel.getByText("Edit relationship")).toHaveCount(0);
      await panel.getByText("Inspect source record").click();
      await expect(panel.locator("aside dd")).toHaveText("Blue");
      await expect(panel.locator(".cn-tabs")).toContainText(
        "3 nodes · 2 edges",
      );
      await panel
        .locator(".neighbors button")
        .filter({ hasText: "Peak" })
        .click();
      await expect(panel.locator("aside h2")).toHaveText("Peak");
      await panel.getByLabel("Previous selection").click();
      await expect(panel.locator("aside dd")).toHaveText("Blue");
    },
  );

  // Connect two persisted nodes and verify the direction in a fresh query.
  test(host + " creates a typed relationship", async ({ page: p }) => {
    await open(p);
    const label = unique(),
      rel = unique();
    await run(
      p,
      "CREATE (a:" +
        label +
        " {name:'Core'}),(b:" +
        label +
        " {name:'Peak'}) RETURN a,b",
    );
    await select(p, "Core");
    await p
      .locator(".cn-browser aside")
      .getByText("Connect", { exact: true })
      .click();
    const dialog = p.locator(".mutation");
    await dialog.getByLabel("New relationship type").fill(rel);
    await dialog.getByLabel("Destination node").selectOption({ index: 2 });
    await dialog.getByText("Add property").click();
    await dialog.getByLabel("Property name 1").fill("line");
    await dialog.getByLabel("Value of line").fill("Express");
    await dialog.getByText("Create relationship").click();
    await expect(p.locator(".cn-browser aside dd")).toHaveText("Express");
    await run(
      p,
      "MATCH (a)-[r:" +
        rel +
        "]->(b) RETURN a.name AS start,r.line AS line,b.name AS finish",
    );
    const row = p.locator(".cn-browser .cn-table tbody tr");
    await expect(row).toHaveCount(1);
    for (const text of ["Core", "Express", "Peak"])
      await expect(row).toContainText(text);
  });

  const connect = async (p: Page, rel: string, context: string) => {
    await p
      .locator(".cn-browser aside")
      .getByText("Connect", { exact: true })
      .click();
    const form = p.locator(".mutation");
    await form.getByLabel("New relationship type").fill(rel);
    await form.getByLabel("Destination node").selectOption({ index: 2 });
    await form.getByText("Add property").click();
    await form.getByLabel("Property name 1").fill("context");
    await form.getByLabel("Value of context").fill(context);
    await form.getByText("Create relationship").click();
    await expect(form).toHaveCount(0);
    await expect(
      p.locator(".cn-browser aside dd").getByText(context, { exact: true }),
    ).toBeVisible();
  };
  // Two parallel edges need distinct path identities immediately, before the next reload.
  test(
    host + " keeps new parallel relationships distinct",
    async ({ page: p }) => {
      await open(p);
      const rel = unique(),
        label = unique();
      await run(
        p,
        "CREATE EDGE TYPE " +
          rel +
          " WITH (context: STRING NOT NULL) DISCRIMINATED BY (context)",
      );
      await run(
        p,
        "CREATE (a:" +
          label +
          " {name:'Root'}),(b:" +
          label +
          " {name:'Leaf'}) RETURN a,b",
      );
      await select(p, "Root");
      await connect(p, rel, "primary");
      await p.locator(".endpoints button").filter({ hasText: "Root" }).click();
      await connect(p, rel, "secondary");
      await expect(p.locator(".cn-tabs")).toContainText("2 nodes · 2 edges");
      await p
        .locator(".cn-browser aside")
        .getByText("Edit relationship", { exact: true })
        .click();
      await expect(
        p.locator(".mutation").getByRole("button", { name: "Add property" }),
      ).toBeEnabled();
      await expect(p.locator(".mutation [role=alert]")).toHaveCount(0);
    },
  );
  // Newly added edges to expanded neighbors must disappear along with the hidden endpoints.
  test(
    host + " collapses neighbors after connecting them",
    async ({ page: p }) => {
      const errors: string[] = [];
      p.on("pageerror", (err) => errors.push(err.message));
      await open(p);
      const label = unique();
      await run(
        p,
        "CREATE (a:" +
          label +
          " {name:'Root'}),(b:" +
          label +
          " {name:'Leaf'}),(a)-[:NEXT_LEAF]->(b) RETURN a",
      );
      await select(p, "Root");
      await p.getByText("Expand neighbors").click();
      await expect(p.locator(".cn-tabs")).toContainText("2 nodes · 1 edge");
      await connect(p, unique(), "second");
      await expect(p.locator(".cn-tabs")).toContainText("2 nodes · 2 edges");
      await p.getByText("Collapse", { exact: true }).click();
      await expect(p.locator(".cn-tabs")).toContainText("1 node · 0 edges");
      await p.getByText("Expand neighbors").click();
      await expect(p.locator(".cn-tabs")).toContainText("2 nodes · 2 edges");
      expect(errors).toEqual([]);
    },
  );

  // The optional panel bundle must boot directly in a browser without Node globals.
  test(
    host + " opens a live graph sample without runtime errors",
    async ({ page: p }) => {
      const errors: string[] = [];
      p.on("pageerror", (error) => errors.push(error.message));
      await open(p);
      await p.getByText("Explore connections", { exact: true }).click();
      await expect(p.locator(".cn-tabs .metrics")).toBeVisible();
      expect(errors).toEqual([]);
    },
  );

  // Planning a write must not execute it. A profile runs it exactly once.
  test(
    host + " visualizes plans and measures execution",
    async ({ page: p }) => {
      await open(p);
      const label = unique();
      const statement = "CREATE (n:" + label + " {name:'once'}) RETURN n";
      await run(p, "EXPLAIN " + statement);
      await expect(p.locator(".plan li").first()).toBeVisible();
      await expect(p.locator(".plan")).toContainText("not executed");
      await run(p, "PROFILE " + statement);
      await expect(p.locator(".plan")).toContainText("Measured execution");
      await expect(p.locator(".commit")).toContainText("Write committed");
      await run(p, "MATCH (n:" + label + ") RETURN count(n) AS total");
      await expect(p.locator(".cn-table tbody td")).toHaveText("1");
    },
  );

  // Start with only endpoints to exercise a database path through an unseen vertex.
  test(
    host + " traverses, collapses, edits and exports typed results",
    async ({ page: p }) => {
      await open(p);
      const label = unique();
      const rel = unique();
      await run(
        p,
        "CREATE (a:" +
          label +
          " {name:'West'}),(b:" +
          label +
          " {name:'Center'}),(c:" +
          label +
          " {name:'East'}),(a)-[:" +
          rel +
          " {line:'Rail'}]->(b),(b)-[:" +
          rel +
          " {line:'Bus'}]->(c),(a)-[:DIRECT]->(c)",
      );
      const count = (name: string) =>
        p.locator("nav summary").filter({ hasText: name }).locator("span");
      await expect(count(label)).toHaveText("3");
      await expect(count(rel)).toHaveText("2");
      await p.getByLabel("Filter schema").fill(label);
      const schema = p.locator(".cn-browser nav");
      await schema.getByText("Count properties", { exact: true }).click();
      await expect(
        schema.locator(".property").filter({ hasText: "name" }).locator("span"),
      ).toHaveText("3");
      await p.getByLabel("Filter schema").clear();
      await run(p, "MATCH (n:" + label + ") WHERE n.name <> 'Center' RETURN n");
      const tabs = p.locator(".cn-tabs");
      await expect(tabs).toContainText("2 nodes · 0 edges");
      await select(p, "East");
      await p.getByLabel("Direction", { exact: true }).selectOption("in");
      await p
        .getByLabel("Relationship type", { exact: true })
        .selectOption(rel);
      await p.getByText("Expand neighbors").click();
      await expect(tabs).toContainText("3 nodes · 1 edge");
      await p.getByText("Collapse", { exact: true }).click();
      await expect(tabs).toContainText("2 nodes · 0 edges");
      await p.getByLabel("Close properties").click();
      await select(p, "West");
      await p.getByLabel("Direction", { exact: true }).selectOption("out");
      await p
        .getByLabel("Relationship type", { exact: true })
        .selectOption(rel);
      await p.getByText("Expand neighbors").click();
      await expect(tabs).toContainText("3 nodes · 1 edge");
      await p.getByText("Collapse", { exact: true }).click();
      await expect(tabs).toContainText("2 nodes · 0 edges");
      const dest = p.getByLabel("Path destination");
      const id = await dest
        .locator("option")
        .filter({ hasText: "East" })
        .getAttribute("value");
      await dest.selectOption(id!);
      await p.getByText("Shortest path", { exact: true }).click();
      await expect(
        p.getByText("Shortest path · 2 hops", { exact: true }),
      ).toBeVisible();
      await expect(tabs).toContainText("3 nodes · 2 edges");
      await run(
        p,
        "MATCH p = (a:" +
          label +
          ")-[r:" +
          rel +
          "]->(b) WHERE a.name='West' RETURN p,a,r,b",
      );
      await select(p, rel);
      await p.getByText("Edit relationship", { exact: true }).click();
      await p.getByLabel("Value of line").fill("Green 'express'");
      await p.getByRole("button", { name: "Save relationship" }).click();
      await expect(p.locator("aside dd")).toHaveText("Green 'express'");
      const file = async (name: string) => {
        const download = p.waitForEvent("download");
        await p.getByRole("link", { name, exact: true }).click();
        const d = await download;
        expect(d.suggestedFilename()).toMatch(
          new RegExp("\\." + name.toLowerCase() + "$"),
        );
        return readFile(await d.path(), "utf8");
      };
      const svg = await file("SVG");
      expect(svg).toContain("<svg");
      expect(svg).toContain("West");
      // Leave space for the label and arrow between the two nodes.
      const coordinates = async (svg: string) =>
        p.evaluate(
          (text) =>
            Array.from(
              new DOMParser()
                .parseFromString(text, "image/svg+xml")
                .querySelectorAll("text"),
            )
              .filter((t) => ["West", "Center"].includes(t.textContent!))
              .map((t) => [
                Number(t.getAttribute("x")),
                Number(t.getAttribute("y")),
              ]),
          svg,
        );
      const positions = await coordinates(svg);
      expect(positions).toHaveLength(2);
      expect(
        Math.hypot(
          positions[1]![0]! - positions[0]![0]!,
          positions[1]![1]! - positions[0]![1]!,
        ),
      ).toBeGreaterThan(170);
      // The saved node positions must take precedence over a fresh randomized layout.
      await p.getByLabel("Graph layout").selectOption("cose");
      const before = await coordinates(await file("SVG"));
      await p.getByLabel("Save layout").click();
      const statement = await p.getByLabel("Cypher").innerText();
      await open(p);
      await run(p, statement);
      expect(await coordinates(await file("SVG"))).toEqual(before);
      // Path-only results omit projected edge properties. The editor must load them.
      await run(
        p,
        "MATCH p = (a:" +
          label +
          ")-[r:" +
          rel +
          "]->(b) WHERE a.name='West' RETURN p",
      );
      await select(p, rel);
      await p.getByText("Edit relationship", { exact: true }).click();
      await expect(p.getByLabel("Value of line")).toHaveValue(
        "Green 'express'",
      );
      await p.locator(".mutation").getByText("Cancel").click();
      await run(
        p,
        "MATCH (a:" +
          label +
          ")-[r:" +
          rel +
          "]->(b) WHERE a.name='West' RETURN r.line AS service",
      );
      await expect(p.locator(".cn-table tbody td")).toHaveText(
        "Green 'express'",
      );
      expect(await file("CSV")).toBe('"service"\r\n"Green \'express\'"\r\n');
    },
  );

  // Explicit browser saves must survive a new page without replaying a statement.
  test(
    host + " creates nodes and restores favorites, pins and layout",
    async ({ page: p }) => {
      await open(p);
      const label = unique();
      await p.getByText("New node", { exact: true }).click();
      await p.getByLabel("Node label", { exact: true }).fill(label);
      await p.getByLabel("Value of name").fill("Bay");
      await p.getByRole("button", { name: "Create node" }).click();
      await expect(p.locator("aside h2")).toHaveText("Bay");
      const query = "MATCH (n:" + label + ") RETURN n";
      await run(p, query);
      await p.getByLabel("Add favorite").click();
      await p.getByLabel("Graph layout").selectOption("circle");
      await p.getByLabel("Style node " + label).click();
      await p.getByLabel("Caption field").selectOption("type");
      await p.getByLabel("Close style").click();
      await select(p, label);
      await p.getByText("Pin", { exact: true }).click();
      await p.getByLabel("Save layout").click();
      await expect(p.getByText("Layout saved")).toBeVisible();
      await p.getByText("Hide", { exact: true }).click();
      await expect(p.locator(".cn-browser aside button")).toHaveCount(0);
      await p.getByText("Show all", { exact: true }).click();
      await expect(p.locator(".cn-browser aside button")).toHaveCount(1);
      await p.getByLabel("Style node " + label).click();
      await p.getByText("Hide type", { exact: true }).click();
      await p.getByLabel("Close style").click();
      await expect(p.locator(".cn-browser aside button")).toHaveCount(0);
      await open(p);
      await p.getByLabel("Query history").click();
      await p.getByRole("button", { name: query, exact: true }).click();
      await expect(p.locator(".cn-tabs .metrics")).toHaveCount(0);
      await p.getByLabel("Cypher").press("Control+Enter");
      await expect(p.getByLabel("Graph layout")).toHaveValue("circle");
      await select(p, label);
      await expect(p.getByText("Unpin", { exact: true })).toBeVisible();
      await expect(p.locator("aside dd")).toHaveText("Bay");
    },
  );
}
