import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers";

// EV designs come from the survey with no map: pick the charger, add the kit
// from the catalogue, and create the proposal straight from the design.
// Runs after the earlier phases, on Owen Lewis's EV project.

test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1440, height: 1200 } });

const pgAdmin = process.env.PG_ADMIN_URL ?? "postgres://postgres:postgres@localhost:5432/postgres";
const e2eDb = pgAdmin.replace(/\/[^/]*$/, "/goinstall_e2e");
const psql = (sql: string) => execFileSync("psql", [e2eDb, "-v", "ON_ERROR_STOP=1", "-qtAc", sql], { encoding: "utf8" });

test("an EV design from the survey with a kit list becomes the proposal", async ({ page }) => {
  psql(`insert into products (company_id, category, model, name, unit, sell_price_pence)
        values ('00000000-0000-4000-8000-000000000001', 'cable', 'SWA6', '6 mm² SWA cable (per metre)', 'metre', 450),
               ('00000000-0000-4000-8000-000000000001', 'electrical', 'ISO40', '40 A outdoor isolator', 'each', 3500)`);

  await signInAs(page, "Alex Morgan");
  await page.goto("/contacts?view=list");
  await page.getByRole("link", { name: "Owen Lewis" }).click();
  await page.getByRole("link", { name: /^EV charger/ }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  await page.getByRole("navigation", { name: "Project sections" }).getByRole("link", { name: /Design$/ }).click();

  // No map: the survey's answers and photos sit beside the form.
  await expect(page.getByRole("heading", { name: "From the survey" })).toBeVisible();
  await expect(page.getByRole("img", { name: /Site plan/ })).toHaveCount(0);
  await page.getByLabel("Cable needed (m)").fill("14");

  // Cable defaults to the cable run; the isolator to one.
  const kit = page.getByRole("region", { name: "Kit" });
  await kit.getByLabel("Add an item").selectOption({ label: "6 mm² SWA cable (per metre) · £4.50" });
  await kit.getByLabel("Add an item").selectOption({ label: "40 A outdoor isolator · £35" });
  await expect(kit.getByLabel("Quantity of 6 mm² SWA cable (per metre)")).toHaveValue("14");
  await expect(kit.getByLabel("Quantity of 40 A outdoor isolator")).toHaveValue("1");
  await kit.getByLabel("Quantity of 40 A outdoor isolator").fill("2");
  // 14 × £4.50 + 2 × £35 = £133.
  await expect(kit.getByText("£133 before VAT")).toBeVisible();
  await expect(page.getByText(/Saved .* ago|Saved just now/)).toBeVisible({ timeout: 20_000 });

  // Remove and re-add keeps the list tidy.
  await kit.getByRole("button", { name: "Remove 40 A outdoor isolator" }).click();
  await expect(kit.getByLabel("Quantity of 40 A outdoor isolator")).toHaveCount(0);

  await page.getByRole("region", { name: "Proposal" }).getByRole("button", { name: /Create proposal|Update proposal/ }).click();
  await page.waitForURL(/\/proposal\?v=/);
  const doc = page.getByRole("article", { name: "Proposal" });
  await expect(doc.getByText("6 mm² SWA cable (per metre)")).toBeVisible();
  await expect(doc.getByText("40 A outdoor isolator")).toHaveCount(0);
});
