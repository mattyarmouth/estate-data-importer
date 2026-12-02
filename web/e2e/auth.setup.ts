import { expect, test as setup } from "@playwright/test";
import { EMAIL, PASSWORD } from "./helpers";

setup("sign in once and save the session", async ({ page }) => {
  await page.goto("/");
  await page.waitForURL("**/login");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Customer onboardings" })).toBeVisible();
  await page.context().storageState({ path: "e2e/.auth/user.json" });
});
