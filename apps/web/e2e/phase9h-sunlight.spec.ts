import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers";

// Panel-by-panel sunlight in the solar designer. The e2e server has no Google
// key, so a stored sunlight map is put in the database directly: sunnier on
// the east half of the plan (1000 kWh/kW a year) than the west (700).
// Runs after phase3b, which put 12 panels on 8 Elm Close's roof.

const pgAdmin = process.env.PG_ADMIN_URL ?? "postgres://postgres:postgres@localhost:5432/postgres";
const e2eDb = pgAdmin.replace(/\/[^/]*$/, "/goinstall_e2e");
const psql = (sql: string) => execFileSync("psql", [e2eDb, "-v", "ON_ERROR_STOP=1", "-qtAc", sql], { encoding: "utf8" });

test.use({ viewport: { width: 1440, height: 1400 } });

test("panels are coloured and labelled by their sunlight", async ({ page }) => {
  const cell = 0.25;
  const cols = 96;
  const rows = 96;
  const bytes = Buffer.alloc(cols * rows * 2);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) bytes.writeUInt16LE(-12 + (c + 0.5) * cell > 0 ? 1000 : 700, (r * cols + c) * 2);
  const response = JSON.stringify({ x0: -12, y0: -12, cell, cols, rows, best: 1000, values: bytes.toString("base64"), imageryDate: "2024-06-03", quality: "HIGH" });
  psql(`
    with p as (update projects set lat = 51.45, lng = -2.59 where site_address_line1 = '8 Elm Close' returning id, company_id)
    insert into roof_data_cache (company_id, project_id, provider, lat, lng, status, imagery_quality, response)
    select company_id, id, 'google_solar_flux', 51.45, -2.59, 'ok', 'HIGH', '${response}'::jsonb from p
    on conflict (company_id, project_id, provider) do update set response = excluded.response, fetched_at = now(), lat = excluded.lat, lng = excluded.lng`);

  await signInAs(page, "Alex Morgan");
  await page.goto("/contacts");
  await page.getByRole("link", { name: "Rachel Bennett" }).click();
  await page.getByRole("link", { name: /8 Elm Close/ }).first().click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  await page.getByRole("navigation", { name: "Project sections" }).getByRole("link", { name: /Design$/ }).click();
  await page.waitForURL(/\/design$/);

  await page.getByLabel("Sunlight per panel").check();
  const summary = page.getByTestId("sunlight-summary");
  await expect(summary).toContainText(/12 panels average \d+% of the best spot, about [\d,]+ kWh a year before system losses/);
  await expect(summary).toContainText("imagery June 2024");
  await expect(summary).toContainText("The quote uses the MCS method");
  await expect(page.getByTestId("sunlight-map")).toBeVisible();
  // East panels get the best sun (445 W × 1000 kWh/kW = 445 kWh), west ones 70%.
  await expect(page.locator("rect[data-sun='100']").first()).toBeAttached();
  await expect(page.locator("rect[data-sun='70']").first()).toBeAttached();
  await expect(page.locator("svg text", { hasText: "445 kWh" }).first()).toBeVisible();
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/sunlight.png` });
  await expect(page.locator("title", { hasText: /panel \d+.*100% of the best spot, about 445 kWh a year/ }).first()).toBeAttached();

  // Off again: panels go back to the plain plan.
  await page.getByLabel("Sunlight per panel").uncheck();
  await expect(summary).toHaveCount(0);
  await expect(page.locator("rect[data-sun]")).toHaveCount(0);
});
