import { expect, newProject, test, uploadFile } from "./helpers";

test("visual: review screen layout", async ({ page }) => {
  await newProject(page, "Visual Ltd");
  await uploadFile(page, "contacts_export.csv");
  await page.getByRole("button", { name: "Start processing" }).click();
  await expect(page.getByRole("heading", { name: "Needs your decision" })).toBeVisible();
  const overview = page.getByRole("region", { name: "Overview", exact: true });
  // The review heading appears before the column data and bundled fonts finish loading.
  const columns = overview.getByRole("list", { name: "How complete each column is" });
  await expect(columns.getByRole("listitem").first()).toBeVisible();
  await page.evaluate(async () => { await document.fonts.ready; });
  await expect(overview).toHaveScreenshot("review-needs-decision.png", { maxDiffPixelRatio: 0.01 });
});

test.describe("visual: sign-in", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test("sign-in page", async ({ page }) => {
    await page.goto("/login");
    await expect(page).toHaveScreenshot("login.png", { maxDiffPixelRatio: 0.01 });
  });
});
