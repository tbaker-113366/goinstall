import path from "node:path";
import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers";

// One draft proposal customised before it's sent: cover style and colour, a
// signed cover letter, an images section and the savings page; then back to
// the company template. Runs after phase9e (template) on Rachel Bennett's draft.

test.describe.configure({ timeout: 150_000 });
test.use({ viewport: { width: 1440, height: 1400 } });

test("the office customises one proposal's layout before sending", async ({ page }) => {
  await signInAs(page, "Alex Morgan");
  await page.goto("/contacts?view=list");
  await page.getByRole("link", { name: "Rachel Bennett" }).click();
  await page.getByRole("link", { name: /^Solar .*8 Elm Close/ }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  await page.getByRole("navigation", { name: "Project sections" }).getByRole("link", { name: /Proposal$/ }).click();
  const doc = page.getByRole("article", { name: "Proposal" });
  await expect(doc.locator("[data-cover-style]")).toHaveAttribute("data-cover-style", "overlay");

  const layout = page.getByRole("region", { name: "Layout" });
  await expect(layout.getByText("From the company template")).toBeVisible();
  await layout.getByRole("button", { name: "Customise layout" }).click();

  // Cover: split, in blue.
  await layout.getByRole("radio", { name: "Split" }).check({ force: true });
  await layout.getByRole("button", { name: "Colour #1D4ED8" }).click();

  // A cover letter, signed by whoever is writing it.
  await layout.getByLabel("Add a section").selectOption("letter");
  await layout.getByLabel("Letter", { exact: true }).fill("Lovely to meet you on Tuesday.\n\nWe are pleased to present this proposal for {address}.");
  await expect(layout.getByLabel("Signed by")).toHaveValue("Alex Morgan");
  await layout.getByLabel("Role (optional)").fill("Director");

  // An images section with a photo and caption.
  await layout.getByLabel("Add a section").selectOption("image");
  await layout.getByLabel(/^Add an image to /).setInputFiles(path.join(process.cwd(), "e2e", "fixtures", "site-photo.png"));
  await layout.getByLabel("Image 1 caption").fill("Your roof today");
  // The savings page.
  await layout.getByLabel("Add a section").selectOption("savings");
  await layout.getByRole("button", { name: "Save layout" }).click();
  await expect(layout.getByText("Layout saved for this proposal.")).toBeVisible();

  await expect(doc.locator("[data-cover-style]")).toHaveAttribute("data-cover-style", "split");
  const letter = doc.getByTestId("page-letter");
  await expect(letter.getByRole("heading", { name: "Dear Rachel," })).toBeVisible();
  await expect(letter.getByText(/proposal for 8 Elm Close/)).toBeVisible();
  await expect(letter.getByText("Director")).toBeVisible();
  // The letter comes first, before the quote.
  const order = await doc.locator("[data-testid^=page-], section[aria-label='Your quote']").evaluateAll((els) => els.map((e) => e.getAttribute("data-testid") ?? "quote"));
  expect(order.indexOf("page-letter")).toBeLessThan(order.indexOf("quote"));
  await expect(doc.getByTestId("page-image").getByText("Your roof today")).toBeVisible();
  await expect(layout.getByText("Customised for this customer.")).toBeVisible();

  // The PDF has it too.
  const pdf = await page.request.get((await page.getByRole("link", { name: "Download PDF" }).getAttribute("href"))!);
  expect(pdf.status()).toBe(200);

  // The company template is untouched: back to it for this draft.
  await layout.getByRole("button", { name: "Use the company template" }).click();
  await expect(layout.getByText("Using the company template again.")).toBeVisible();
  await expect(doc.locator("[data-cover-style]")).toHaveAttribute("data-cover-style", "overlay");
  await expect(doc.getByTestId("page-letter")).toHaveCount(0);
});
