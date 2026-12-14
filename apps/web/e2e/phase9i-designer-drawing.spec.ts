import { expect, test, type Page } from "@playwright/test";
import { signInAs } from "./helpers";

// Drawing a roof corner by corner, reshaping it, choosing a panel from the
// library and the full-screen designer. Runs after phase3b and phase9h, on
// 8 Elm Close's design (one 8 m roof at the centre, so the plan shows 24 m).

test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1440, height: 1400 } });

async function planPoint(page: Page, x: number, y: number) {
  const box = (await page.getByRole("img", { name: /Roof plan/ }).boundingBox())!;
  const k = Math.min(box.width, box.height) / 24;
  return { x: box.x + box.width / 2 + x * k, y: box.y + box.height / 2 + y * k };
}

test("draw an odd-shaped roof, reshape it, pick a panel and go full screen", async ({ page }) => {
  await signInAs(page, "Alex Morgan");
  await page.goto("/contacts");
  await page.getByRole("link", { name: "Rachel Bennett" }).click();
  await page.getByRole("link", { name: /8 Elm Close/ }).first().click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  await page.getByRole("navigation", { name: "Project sections" }).getByRole("link", { name: /Design$/ }).click();
  await page.waitForURL(/\/design$/);
  await expect(page.getByRole("button", { name: /Roof A · south/ })).toBeVisible();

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
