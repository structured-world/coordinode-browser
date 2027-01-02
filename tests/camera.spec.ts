import { test, expect } from "@playwright/test";
import type { Core } from "cytoscape";

test.use({ viewport: { width: 1280, height: 720 } });

// Exercise real renderer inputs against the embedded host. Read the canvas transform
// for assertions only, so a second native wheel handler cannot go unnoticed.
test("wheel anchors, focus flights and selected pivots survive camera gestures", async ({
  page,
}) => {
  const url = process.env.BROWSER_TEST_EMBEDDED;
  if (!url) throw Error("A disposable embedded host is required");
  await page.goto(url);
  await page.getByLabel("Inspect graph", { exact: true }).click();
  const code = page.getByLabel("Cypher", { exact: true });
  const label = "Camera" + crypto.randomUUID().replaceAll("-", "");
  await code.fill(
    `CREATE (a:${label} {name:'Planner'})-[r:READS]->(b:${label} {name:'Catalog'}) CREATE (a)-[s:WRITES]->(c:${label} {name:'Ledger'}) CREATE (b)-[t:CONTACTS]->(d:${label} {name:'Search'}) RETURN a,b,c,d,r,s,t`,
  );
  await code.press("Control+Enter");
  await expect(page.locator(".cn-tabs")).toContainText("4 nodes · 3 edges");
  await page.getByLabel("Group close nodes").selectOption("0");
  const canvas = page.locator(".cn-canvas");
  // Wait for the opening Quasar dialog to stop scaling the viewport.
  await canvas.hover();
  const planar = () =>
    canvas.evaluate((el) => {
      const cy = (el as HTMLElement & { _cyreg: { cy: Core } })._cyreg.cy;
      const { x, y } = cy.nodes().first().renderedPosition();
      return { x, y, zoom: cy.zoom(), cx: cy.width() / 2, cy: cy.height() / 2 };
    });
  await expect.poll(async () => (await planar()).zoom).toBeGreaterThan(0);
  const start = await planar();
  const box = (await canvas.boundingBox())!;
  const mouse = page.mouse;
  await mouse.move(box.x + start.x, box.y + start.y);
  await mouse.wheel(0, -100);
  await expect
    .poll(async () => (await planar()).zoom / start.zoom)
    .toBeCloseTo(Math.exp(0.165), 3);
  const scaled = await planar();
  expect(Math.hypot(scaled.x - start.x, scaled.y - start.y)).toBeLessThan(1);
  await mouse.dblclick(box.x + scaled.x, box.y + scaled.y);
  await expect
    .poll(async () => {
      const n = await planar();
      return Math.hypot(n.x - n.cx, n.y - n.cy);
    })
    .toBeLessThan(1);
  await page.getByText("3D", { exact: true }).click();
  const space = page.locator(".space");
  const node = space.locator('button[title="Planner"]');
  await node.click();
  const pos = () =>
    node.evaluate((n) => ({
      x: parseFloat(n.style.left),
      y: parseFloat(n.style.top),
    }));
  const anchor = await pos();
  const distance = async () => {
    const n = await pos();
    return Math.hypot(n.x - anchor.x, n.y - anchor.y);
  };
  const view = (await space.boundingBox())!;
  await node.hover();
  const width = () => node.evaluate((el) => parseFloat(el.style.width));
  const originalWidth = await width();
  await mouse.wheel(0, -120);
  await expect.poll(width).toBeCloseTo(originalWidth * Math.exp(0.198), 1);
  expect(await distance()).toBeLessThan(1);
  const other = space.locator('button[title="Ledger"]');
  const before = await other.getAttribute("style");
  await mouse.move(view.x + 55, view.y + 105);
  await mouse.down();
  await mouse.move(view.x + 146, view.y + 141, { steps: 10 });
  await mouse.up();
  await expect(other).not.toHaveAttribute("style", before!);
  expect(await distance()).toBeLessThan(1);
  await mouse.move(view.x + 55, view.y + 105);
  await mouse.down({ button: "right" });
  await mouse.move(view.x + 117, view.y + 143, { steps: 8 });
  await mouse.up({ button: "right" });
  await expect.poll(distance).toBeGreaterThan(15);
  await node.dblclick();
  await expect
    .poll(async () => {
      const n = await pos();
      return Math.hypot(n.x - view.width / 2, n.y - view.height / 2);
    })
    .toBeLessThan(1);
  await expect(page.locator(".cn-tabs")).toContainText("4 nodes · 3 edges");
});

// A queued wheel frame must not steal control from a new gesture. With
// reduced motion a pinch takes effect immediately, without a second native zoom.
test("interrupt zoom and respect precision gestures with reduced motion", async ({
  page,
}) => {
  const url = process.env.BROWSER_TEST_EMBEDDED;
  if (!url) throw Error("A disposable embedded host is required");
  await page.goto(url);
  await page.getByLabel("Inspect graph", { exact: true }).click();
  const code = page.getByLabel("Cypher", { exact: true });
  await code.fill("MATCH (n) RETURN n LIMIT 2");
  await code.press("Control+Enter");
  await expect(page.locator(".cn-tabs")).toContainText("2 nodes");
  const canvas = page.locator(".cn-canvas");
  await canvas.hover();
  const gesture = async (cancel: boolean) =>
    canvas.evaluate(async (el, cancel) => {
      const cy = (el as HTMLElement & { _cyreg: { cy: Core } })._cyreg.cy;
      const before = cy.zoom();
      const rect = el.getBoundingClientRect();
      el.dispatchEvent(
        new WheelEvent("wheel", {
          ctrlKey: true,
          deltaY: -2.5,
          clientX: rect.left + 50,
          clientY: rect.top + 50,
          cancelable: true,
        }),
      );
      if (cancel) el.dispatchEvent(new PointerEvent("pointerdown"));
      const immediate = cy.zoom() / before;
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
      return [immediate, cy.zoom() / before];
    }, cancel);
  expect(await gesture(true)).toEqual([1, 1]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const expected = Math.exp(0.025);
  expect(await gesture(false)).toEqual([expected, expected]);
});
