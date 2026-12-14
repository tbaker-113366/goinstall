import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import jpeg from "jpeg-js";
import { signInAs } from "./helpers";

// Drawing a roof corner by corner, reshaping it, choosing a panel from the
// library and the full-screen designer. Runs after phase3b and phase9h, on
// 8 Elm Close's design (one 8 m roof at the centre, so the plan shows 24 m).

test.describe.configure({ timeout: 120_000 });

const pgAdmin = process.env.PG_ADMIN_URL ?? "postgres://postgres:postgres@localhost:5432/postgres";
const e2eDb = pgAdmin.replace(/\/[^/]*$/, "/goinstall_e2e");
const psql = (sql: string) => execFileSync("psql", [e2eDb, "-v", "ON_ERROR_STOP=1", "-qtAc", sql], { encoding: "utf8" });
test.use({ viewport: { width: 1440, height: 1400 } });

async function planPoint(page: Page, x: number, y: number) {
  const box = (await page.getByRole("img", { name: /Roof plan/ }).boundingBox())!;
  const k = Math.min(box.width, box.height) / 24;
  return { x: box.x + box.width / 2 + x * k, y: box.y + box.height / 2 + y * k };
}

test("draw an odd-shaped roof, reshape it, pick a panel and go full screen", async ({ page }) => {
  // The e2e server has no Google key, so Google's aerial photo is stored
  // directly (phase9h put the site at 51.45, -2.59): 20 m square of grey.
  const size = 40;
  const rgba = Buffer.alloc(size * size * 4, 128);
  const pic = jpeg.encode({ data: rgba, width: size, height: size }, 80).data.toString("base64");
  const response = JSON.stringify({ x0: -10, y0: -10, width: 20, height: 20, imageryDate: "2024-06-03", quality: "HIGH", jpeg: pic });
  psql(`
    insert into roof_data_cache (company_id, project_id, provider, lat, lng, status, imagery_quality, response)
    select company_id, id, 'google_solar_photo', 51.45, -2.59, 'ok', 'HIGH', '${response}'::jsonb from projects where site_address_line1 = '8 Elm Close'
    on conflict (company_id, project_id, provider) do update set response = excluded.response, fetched_at = now()`);

  await signInAs(page, "Alex Morgan");
  await page.goto("/contacts");
  await page.getByRole("link", { name: "Rachel Bennett" }).click();
  await page.getByRole("link", { name: /8 Elm Close/ }).first().click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  await page.getByRole("navigation", { name: "Project sections" }).getByRole("link", { name: /Design$/ }).click();
  await page.waitForURL(/\/design$/);
  await expect(page.getByRole("button", { name: /Roof A · south/ })).toBeVisible();
  // Google's sharp aerial photo (Solar API) is laid under the plan.
  await expect(page.getByTestId("site-photo")).toBeAttached();
  const photo = await page.request.get((await page.getByTestId("site-photo").getAttribute("href"))!);
  expect(photo.headers()["content-type"]).toBe("image/jpeg");

  // Two-finger (trackpad) scrolling moves the photo; the mouse wheel zooms.
  const svg = page.getByRole("img", { name: /Roof plan/ });
  const vb = async () => (await svg.getAttribute("viewBox"))!.split(" ").map(Number);
  const start = await vb();
  const mid = await planPoint(page, 0, 6);
  await page.mouse.move(mid.x, mid.y);
  await page.mouse.wheel(30, 12);
  await expect.poll(async () => (await vb())[0]).toBeGreaterThan(start[0]!);
  expect((await vb())[2]).toBeCloseTo(start[2]!);
  await page.mouse.wheel(0, -100);
  await expect.poll(async () => (await vb())[2]).toBeLessThan(start[2]!);
  await page.mouse.wheel(0, 100);
  await expect.poll(async () => (await vb())[2]).toBeCloseTo(start[2]!);
  await page.mouse.wheel(-30, -12);
  await expect.poll(async () => (await vb())[0]).toBeCloseTo(start[0]!, 1);

  // Select every panel on Roof A by dragging a box from a roof corner, and wire them.
  const from = await planPoint(page, -3.2, -1.9);
  const to = await planPoint(page, 3.85, 1.95);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await expect(page.getByTestId("pick-box")).toBeAttached();
  await page.mouse.up();
  const bar = page.getByTestId("selection-bar");
  await expect(bar).toContainText("12 panels selected");
  await bar.getByLabel("Put selected panels on a string").selectOption({ label: "String 1" });
  await expect(page.getByRole("status").filter({ hasText: "12 panels on string 1." })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(bar).toHaveCount(0);

  // Click one panel, Shift-click another, and delete both.
  const panelRect = (n: number) => page.locator("svg rect").filter({ has: page.locator("title", { hasText: new RegExp(`^Roof A.* panel ${n}(,|$)`) }) });
  await panelRect(12).click();
  await panelRect(11).click({ modifiers: ["Shift"] });
  await expect(bar).toContainText("2 panels selected");
  await page.keyboard.press("Delete");
  await expect(page.getByRole("status").filter({ hasText: "2 panels removed." })).toBeVisible();
  await expect(page.getByRole("button", { name: /Roof A · south · 35° · 10 panels/ })).toBeVisible();

  // Panels tool: press on a panel and drag out to add copies of it.
  await page.getByRole("toolbar", { name: "Design tools" }).getByRole("button", { name: "Panels", exact: true }).click();
  const first = (await panelRect(1).boundingBox())!;
  await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x - 5, to.y - 5, { steps: 10 });
  await page.mouse.up();
  await expect(page.getByRole("status").filter({ hasText: /2 panels added to Roof A/ })).toBeVisible();
  await page.getByRole("toolbar", { name: "Design tools" }).getByRole("button", { name: "Select" }).click();

  // A five-cornered roof to the east, gutter along the bottom (south) edge.
  const tools = page.getByRole("toolbar", { name: "Design tools" });
  await tools.getByRole("button", { name: "Draw roof" }).click();
  await expect(page.getByText(/Click each corner of the roof face/)).toBeVisible();
  for (const [x, y] of [[5.5, 4], [11, 4], [11, 0.5], [9, -1.5], [5.5, 0.5]]) {
    const p = await planPoint(page, x, y);
    await page.mouse.click(p.x, p.y);
  }
  await expect(page.getByText("5 corners")).toBeVisible();
  await expect(page.getByTestId("roof-draft")).toBeAttached();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: /Roof B added, facing south at 35°/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Roof B" })).toBeVisible();
  // A drawn roof has no width/depth boxes: its corners are the shape.
  await expect(page.getByLabel("Along ridge (m)")).toHaveCount(0);
  const area = page.getByText(/m² of roof · drawn shape/);
  const before = await area.textContent();
  await expect(page.getByTestId("roof-corner")).toHaveCount(5);

  // Move a corner with the keyboard (the alternative to dragging it).
  await page.getByRole("button", { name: /Roof B corner 2/ }).focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press("Shift+ArrowRight");
  await expect(area).not.toHaveText(before!);

  // Fill it, then change the pitch: the corners stay put over the photo.
  await page.getByRole("button", { name: "Fill panels" }).last().click();
  await expect(page.getByRole("status").filter({ hasText: /panels placed on Roof B/ })).toBeVisible();
  await page.getByLabel("Pitch (°)").fill("40");
  await expect(page.getByRole("button", { name: /Roof B · south · 40°/ })).toBeVisible();

  // Pick another panel straight from the library.
  await page.getByRole("button", { name: "Find another panel in the library" }).click();
  await page.getByLabel("Find a panel").fill("400");
  const found = page.getByRole("list", { name: "Panels found" }).getByRole("button");
  await expect(found.first()).toBeVisible();
  await found.first().click();
  await expect(page.getByRole("status").filter({ hasText: /Panel chosen|no size for this panel/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Find another panel in the library" })).toBeVisible();

  // Full screen: the plan fills the window; Escape leaves it.
  await page.getByRole("button", { name: "Full screen" }).click();
  await expect(page.getByTestId("designer-summary")).toContainText(/panels/);
  const plan = (await page.getByRole("img", { name: /Roof plan/ }).boundingBox())!;
  expect(plan.height).toBeGreaterThan(1000);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Full screen" })).toBeVisible();
  expect((await page.getByRole("img", { name: /Roof plan/ }).boundingBox())!.height).toBeLessThan(plan.height);
});
