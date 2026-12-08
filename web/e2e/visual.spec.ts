import { expect, newProject, test, uploadFile } from "./helpers";

test("visual: review screen layout", async ({ page }) => {
  await newProject(page, "Visual Ltd");
  await uploadFile(page, "contacts_export.csv");
  await page.getByRole("button", { name: "Start processing" }).click();
  await expect(page.getByRole("heading", { name: "Needs your decision" })).toBeVisible();
  await expect(page.locator("main section").first()).toHaveScreenshot("review-needs-decision.png", { maxDiffPixelRatio: 0.01 });
});

test.describe("visual: sign-in", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test("sign-in page", async ({ page }) => {
    await page.goto("/login");
    await expect(page).toHaveScreenshot("login.png", { maxDiffPixelRatio: 0.01 });
  });
});
