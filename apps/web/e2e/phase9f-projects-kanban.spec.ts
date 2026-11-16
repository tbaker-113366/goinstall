import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers";

// Projects as a Kanban board: the view is remembered, cards move with the
// "Move to" list (the keyboard alternative to dragging), forward moves ask
// first and Lost needs a reason.

test.use({ viewport: { width: 1600, height: 1100 } });

test("projects kanban: switch view, reopen a lost project, move it on and back to lost", async ({ page }) => {
  await signInAs(page, "Alex Morgan");
  await page.goto("/projects");
  await page.getByRole("group", { name: "View" }).getByRole("button", { name: "Kanban" }).click();
  const board = page.getByTestId("projects-board");
  await expect(board).toBeVisible();
  const column = (name: string) => board.getByRole("region", { name: new RegExp(`^${name} \\d+`) });
  await expect(column("Enquiry")).toBeVisible();

  // Remembered on the next visit.
  await page.goto("/projects");
  await expect(page.getByTestId("projects-board")).toBeVisible();

  // A lost project, reopened back to Enquiry (no question asked).
  const card = column("Lost").getByTestId("project-card").first();
  const title = (await card.getByRole("link").textContent())!;
  const select = () => board.getByRole("combobox", { name: `Move ${title} to` });
  await select().selectOption({ label: "Enquiry" });
  await expect(column("Enquiry").getByRole("link", { name: title })).toBeVisible();

  // Forward to Survey asks first; saying yes moves it.
  page.once("dialog", (d) => {
    expect(d.message()).toContain("normally set automatically");
    void d.accept();
  });
  await select().selectOption({ label: "Survey" });
  await expect(column("Survey").getByRole("link", { name: title })).toBeVisible();
  await page.reload();
  await expect(column("Survey").getByRole("link", { name: title })).toBeVisible();

  // Back to Lost needs a reason.
  await select().selectOption({ label: "Lost" });
  const dialog = page.getByRole("dialog", { name: `Mark ${title} as lost` });
  await dialog.getByLabel("Reason").fill("Customer went quiet");
  await dialog.getByRole("button", { name: "Mark lost" }).click();
  await expect(column("Lost").getByRole("link", { name: title })).toBeVisible();

  // Back to the list for the other tests.
  await page.getByRole("group", { name: "View" }).getByRole("button", { name: "List" }).click();
  await expect(page.getByRole("table")).toBeVisible();
});
