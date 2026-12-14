import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers";

// Schedule by engineer: a row per engineer, drag a job onto someone else,
// change who's on it from the booking, and filter to one engineer.

test.describe.configure({ timeout: 150_000 });
test.use({ viewport: { width: 1440, height: 1200 } });
const todayUk = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

test("the office assigns and hands over a job on the engineer schedule", async ({ page }) => {
  // A weekday three weeks out, clear of the earlier phases' bookings.
  let day = addDays(todayUk(), 21);
  while ([0, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay())) day = addDays(day, 1);

  await signInAs(page, "Alex Morgan");
  await page.goto("/contacts?view=list");
  await page.getByRole("link", { name: "Owen Lewis" }).click();
  await page.getByRole("link", { name: /^EV charger/ }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  await page.getByRole("navigation", { name: "Project sections" }).getByRole("link", { name: /Schedule$/ }).click();
  const install = page.getByRole("region", { name: "New booking" });
  await install.getByLabel("Start date").fill(day);
  await install.getByLabel("Length", { exact: true }).fill("1");
  await install.getByLabel("Install team").selectOption({ label: "Install team A · Dan" });
  await install.getByRole("button", { name: "Book install" }).click();
  await expect(install.getByText(/Install booked/)).toBeVisible();

  // Engineers layout: Dan's row has it through his team; Lee's is free.
  await page.goto(`/schedule?view=week&date=${day}`);
  await page.getByRole("navigation", { name: "Layout" }).getByRole("link", { name: "Engineers" }).click();
  await page.waitForURL(/by=engineer/);
  const job = /EV charger installation/;
  const cell = (who: string) => page.getByTestId(`cell-${who}-${day}`);
  await expect(cell("Dan Hughes").getByRole("button", { name: job })).toBeVisible();
  await expect(cell("Lee Carter").getByRole("button", { name: job })).toHaveCount(0);

  // Drag it onto Lee Carter, the next day.
  const next = addDays(day, 1);
  await cell("Dan Hughes").getByRole("button", { name: job }).dragTo(page.getByTestId(`cell-Lee Carter-${next}`));
  await expect(page.getByTestId(`cell-Lee Carter-${next}`).getByRole("button", { name: job })).toBeVisible();
  await expect(cell("Dan Hughes").getByRole("button", { name: job })).toHaveCount(0);

  // From the booking: take Lee off and put Dan on directly.
  await page.getByTestId(`cell-Lee Carter-${next}`).getByRole("button", { name: job }).click();
  const dialog = page.getByRole("dialog", { name: "EV charger installation" });
  await expect(dialog.getByRole("checkbox", { name: /Lee Carter/ })).toBeChecked();
  await dialog.getByRole("checkbox", { name: /Lee Carter/ }).uncheck();
  await dialog.getByRole("checkbox", { name: /Dan Hughes/ }).check();
  await dialog.getByRole("button", { name: "Save people" }).click();
  await expect(dialog.getByText(/People updated/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId(`cell-Lee Carter-${next}`).getByRole("button", { name: job })).toHaveCount(0);
  await expect(page.getByTestId(`cell-Dan Hughes-${next}`).getByRole("button", { name: job })).toBeVisible();

  // Filter to Lee: the job isn't his any more.
  await page.getByRole("combobox", { name: "Engineer", exact: true }).selectOption({ label: "Lee Carter" });
  await page.waitForURL(/engineer=/);
  await expect(page.getByRole("button", { name: job })).toHaveCount(0);
});
