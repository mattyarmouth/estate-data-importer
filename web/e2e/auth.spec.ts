import { checkScreen, EMAIL, expect, PASSWORD, test } from "./helpers";

test.describe("signing in", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("wrong password shows a plain message; right password signs in; sign out ends the session", async ({ page }) => {
    await page.goto("/");
    await page.waitForURL("**/login");
    await checkScreen(page);
    await page.getByLabel("Email").fill(EMAIL);
    await page.getByLabel("Password").fill("not the password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toHaveText("That email and password don't match. Please try again.");

    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { name: "Customer onboardings" })).toBeVisible();
    await checkScreen(page);

    await page.getByRole("button", { name: "Sign out" }).click();
    await page.waitForURL("**/login");
    await page.goto("/");
    await page.waitForURL("**/login"); // session really ended
  });

  test("the app download page is open to anyone, with no sign-in", async ({ page }) => {
    await page.goto("/download");
    await expect(page.getByRole("heading", { name: "Get the phone app" })).toBeVisible();
    expect(page.url()).not.toContain("/login");
    await expect(page.getByRole("heading", { name: "Android" })).toBeVisible();
    await checkScreen(page);
  });
});
