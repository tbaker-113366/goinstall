import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { CRON_SECRET, OUTBOX } from "../playwright.config";
import { signInAs } from "./helpers";

// Tasks with reminders: added on a project for a colleague, reminded by the
// reminder check (in the app and by email, once), ticked off, and the Tasks page.

test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1440, height: 1100 } });

const emails = () => readFileSync(OUTBOX, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as { to: string; subject: string; text: string });
/** A datetime-local value in UK time, `days` from now. */
const ukLocal = (days: number, time: string) => {
  const d = new Date(Date.now() + days * 86_400_000);
  return `${new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(d)}T${time}`;
};

test("a task for a colleague: reminder in the app and by email, then ticked off", async ({ page, request }) => {
  await signInAs(page, "Alex Morgan");
  await page.goto("/contacts?view=list");
  await page.getByRole("link", { name: "Rachel Bennett" }).click();
  await page.getByRole("link", { name: /8 Elm Close/ }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const card = page.getByRole("region", { name: /^Tasks/ });
  await card.getByRole("button", { name: "Add task" }).click();
  await card.getByLabel("Task").fill("Chase the scaffold quote");
  await card.getByLabel("Due (optional)").fill(ukLocal(1, "10:00"));
  // A reminder needs a due time or a chosen time.
  await card.getByLabel("Reminder").selectOption("At a time I choose");
  await card.getByLabel("Remind me at").fill(ukLocal(-1, "09:00"));
  await card.getByLabel("For").selectOption({ label: "Priya Shah" });
  await card.getByRole("button", { name: "Add task" }).last().click();
  await expect(card.getByTestId("task").filter({ hasText: "Chase the scaffold quote" })).toContainText("For Priya Shah");

  // The reminder check: only with the secret, and each reminder once.
  expect((await request.get("/api/cron/tasks")).status()).toBe(401);
  const run = await request.get("/api/cron/tasks", { headers: { Authorization: `Bearer ${CRON_SECRET}` } });
  expect((await run.json()).reminded).toBe(1);
  expect((await (await request.get("/api/cron/tasks", { headers: { Authorization: `Bearer ${CRON_SECRET}` } })).json()).reminded).toBe(0);
  await expect.poll(() => emails().some((e) => e.to === "priya@brightside.test" && e.subject === "Reminder: Chase the scaffold quote")).toBe(true);
  expect(emails().find((e) => e.subject === "Reminder: Chase the scaffold quote")!.text).toContain("Rachel Bennett");

  // Priya sees it in her bell and on her task list, and ticks it off.
  await signInAs(page, "Priya Shah");
  await page.goto("/notifications");
  await expect(page.getByText("Reminder: Chase the scaffold quote")).toBeVisible();
  await expect(page.getByText("New task: Chase the scaffold quote")).toBeVisible();
  await page.goto("/tasks");
  const task = page.getByTestId("task").filter({ hasText: "Chase the scaffold quote" });
  await expect(task).toContainText("Reminder sent");
  await expect(task.getByRole("link", { name: /8 Elm Close/ })).toBeVisible();
  await task.getByRole("checkbox", { name: "Done: Chase the scaffold quote" }).check();
  await expect(page.getByTestId("task").filter({ hasText: "Chase the scaffold quote" })).toHaveCount(0);
  await page.getByRole("link", { name: "Done", exact: true }).click();
  await expect(page.getByTestId("task").filter({ hasText: "Chase the scaffold quote" })).toBeVisible();
});

test("the Tasks page: add your own, edit it, overdue and delete", async ({ page }) => {
  await signInAs(page, "Alex Morgan");
  await page.goto("/tasks");
  const form = page.getByRole("region", { name: "New task" });
  await form.getByLabel("Task").fill("Renew van insurance");
  await form.getByLabel("Reminder").selectOption("1 hour before");
  await form.getByRole("button", { name: "Add task" }).click();
  await expect(form.getByText("Set a due date and time for the reminder, or choose a time for it.")).toBeVisible();
  await form.getByLabel("Due (optional)").fill(ukLocal(-2, "12:00"));
  await form.getByRole("button", { name: "Add task" }).click();
  await expect(form.getByText("Task added.")).toBeVisible();
  const overdue = page.getByRole("region", { name: "Overdue" }).getByTestId("task").filter({ hasText: "Renew van insurance" });
  await expect(overdue).toContainText("Overdue: was due");

  await overdue.getByRole("button", { name: "Edit Renew van insurance" }).click();
  await overdue.getByLabel("Due (optional)").fill(ukLocal(5, "12:00"));
  await overdue.getByRole("button", { name: "Save task" }).click();
  const upcoming = page.getByRole("region", { name: "Coming up" }).getByTestId("task").filter({ hasText: "Renew van insurance" });
  await expect(upcoming).toBeVisible();
  await expect(upcoming).toContainText(/Reminder \d+ \w+/);

  page.once("dialog", (d) => void d.accept());
  await upcoming.getByRole("button", { name: "Delete Renew van insurance" }).click();
  await expect(page.getByTestId("task").filter({ hasText: "Renew van insurance" })).toHaveCount(0);
});
