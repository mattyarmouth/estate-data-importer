// The phone app (mobile/), as its web build at phone size, against the same test server as the website.
// Built with: cd mobile && npx expo export -p web   (the "phone-app" project serves it on port 8081)
import { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { EMAIL, expect, FIX, forgetSavedLayouts, PASSWORD, test } from "./helpers";

test.use({ storageState: { cookies: [], origins: [] } });

/** Nothing pokes out past the right edge of the screen (WCAG reflow: works at 320px wide, i.e. 400% zoom on a laptop). */
async function fitsTheScreen(page: Page) {
  const wide = await page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    return [...document.querySelectorAll("body *")].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.right > w + 1 && getComputedStyle(e).visibility !== "hidden";
    }).slice(0, 5).map((e) => `${(e.textContent || e.tagName).slice(0, 40)} (right edge ${Math.round(e.getBoundingClientRect().right)}px)`);
  });
  expect(wide, "things wider than the screen").toEqual([]);
}

/** What a screen reader relies on: names on every control, headings, no serious accessibility problems. */
async function screenReaderReady(page: Page) {
  const r = await new AxeBuilder({ page }).disableRules(["region", "landmark-one-main", "page-has-heading-one"]).analyze();
  const serious = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ")}`), "accessibility").toEqual([]);
  const text = await page.locator("body").innerText();
  expect(text, "issue codes visible to users").not.toMatch(/\b[A-Z]{3,}(?:_[A-Z]+)+\b/);
}

async function check(page: Page) {
  await page.waitForTimeout(300);
  await fitsTheScreen(page);
  await screenReaderReady(page);
}

test("phone app: sign in, upload, match columns, review, create the import files and find a record", async ({ page, baseURL }) => {
  forgetSavedLayouts();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Data Importer" })).toBeVisible();
  await check(page);
  await page.getByRole("button", { name: "Use a different server" }).click();
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password").fill("not the password");
  await page.getByLabel("Server").fill(baseURL!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("That email and password don't match. Please try again.")).toBeVisible();
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "This phone" })).toBeVisible();
  await check(page);

  const name = `Phone app customer ${Date.now()}`;
  await page.getByRole("button", { name: "New customer onboarding" }).click();
  await page.getByLabel("Customer name").fill(name);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("button", { name: "Upload a contacts file" })).toBeVisible();
  await check(page);

  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload a contacts file" }).click();
  await (await chooser).setFiles(FIX("agency_contacts_export.csv"));
  await expect(page.getByText("Match the columns").first()).toBeVisible({ timeout: 60_000 });
  await check(page);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("What we worked out").first()).toBeVisible({ timeout: 60_000 });
  for (const r of await page.getByRole("radio", { name: /day first/i }).all()) await r.click();
  await check(page);
  await page.getByRole("button", { name: "Start processing" }).click();

  await expect(page.getByText("Needs your decision").first()).toBeVisible({ timeout: 120_000 });
  await check(page);
  await page.getByRole("button", { name: /Next to decide/ }).click();
  await check(page);

  // make a decision: it shows at once, the toast offers Undo, and undo puts it back
  const before = await page.getByText(/^\d+ contacts? waiting$/).first().textContent();
  await page.getByRole("button", { name: "Leave out" }).first().click();
  await expect(page.getByText(/^Decided: Leave out/).first()).toBeVisible();
  const toast = page.getByRole("alert").filter({ hasText: "left out" });
  await expect(toast.getByRole("button", { name: "Undo" })).toBeVisible();
  await expect(page.getByText(/^\d+ contacts? waiting$/).first()).not.toHaveText(before!);
  await toast.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Undone.")).toBeVisible();
  await expect(page.getByText(/^\d+ contacts? waiting$/).first()).toHaveText(before!);

  await page.getByRole("button", { name: "Create import files anyway" }).click();
  await page.getByRole("button", { name: "Create the files anyway" }).click();
  await expect(page.getByText("Your import files are ready")).toBeVisible({ timeout: 120_000 });
  await check(page);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download Import file" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.csv$/);

  await page.getByRole("button", { name: "Find a record" }).click();
  await page.getByRole("textbox").first().fill("AG00467");
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("link", { name: /AG00467/ }).first().click();
  await expect(page.getByText("What happened")).toBeVisible();
  await check(page);

  // signing out asks first
  await page.goto("/");
  await page.getByRole("button", { name: /^Sign out/ }).click();
  await expect(page.getByText("Sign out of Data Importer?")).toBeVisible();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Data Importer" })).toBeVisible();
});

test("phone app on a 320px-wide screen: still fits, nothing cut off", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/");
  await page.getByRole("button", { name: "Use a different server" }).click();
  await check(page);
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByLabel("Server").fill(baseURL!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "This phone" })).toBeVisible();
  await check(page);
  await page.getByRole("button", { name: "New customer onboarding" }).click();
  await expect(page.getByLabel("Customer name")).toBeVisible();
  await check(page);
});

test.describe("in dark mode", () => {
  test.use({ colorScheme: "dark" });

  test("phone app follows the phone's dark setting, with readable contrast everywhere", async ({ page, baseURL }) => {
    await page.goto("/");
    const bg = await page.evaluate(() => getComputedStyle(document.querySelector("#root > div") ?? document.body).backgroundColor);
    await page.getByRole("button", { name: "Use a different server" }).click();
    await check(page);
    await page.getByLabel("Email").fill(EMAIL);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByLabel("Server").fill(baseURL!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { name: "This phone" })).toBeVisible();
    await check(page);
    const card = await page.getByRole("heading", { name: "This phone" }).evaluate((h) => getComputedStyle(h).color);
    expect(card, "headings are light on a dark background").toBe("rgb(241, 245, 249)");
    await page.getByRole("button", { name: "New customer onboarding" }).click();
    await expect(page.getByLabel("Customer name")).toBeVisible();
    await check(page);
    void bg;

    // the busiest screens: column matching and the review cards
    forgetSavedLayouts();
    await page.getByLabel("Customer name").fill(`Dark mode customer ${Date.now()}`);
    await page.getByRole("button", { name: "Create project" }).click();
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Upload a contacts file" }).click();
    await (await chooser).setFiles(FIX("agency_contacts_export.csv"));
    await expect(page.getByText("Match the columns").first()).toBeVisible({ timeout: 60_000 });
    await check(page);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("What we worked out").first()).toBeVisible({ timeout: 60_000 });
    for (const r of await page.getByRole("radio", { name: /day first/i }).all()) await r.click();
    await page.getByRole("button", { name: "Start processing" }).click();
    await expect(page.getByText("Needs your decision").first()).toBeVisible({ timeout: 120_000 });
    await page.getByRole("button", { name: /Next to decide/ }).click();
    await check(page);
    await page.screenshot({ path: "test-results/phone-app-dark-review.png" });
  });
});

test("phone app switches between light and dark while open, and stays on the same screen", async ({ page, baseURL }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await page.getByRole("button", { name: "Use a different server" }).click();
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByLabel("Server").fill(baseURL!);
  await page.getByRole("button", { name: "Sign in" }).click();
  const name = `Theme switch ${Date.now()}`;
  await page.getByRole("button", { name: "New customer onboarding" }).click();
  await page.getByLabel("Customer name").fill(name);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("button", { name: "Upload a contacts file" })).toBeVisible();
  const url = page.url();
  // The project name is ordinary text, so its colour flips with the theme. (The button label is white in both themes,
  // and which "Upload a contacts file" text rendered last used to depend on timing.)
  const colour = () => page.getByText(name).first().evaluate((e) => getComputedStyle(e).color);
  const lightText = await colour();

  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(colour).not.toBe(lightText);
  await expect(page.getByRole("button", { name: "Upload a contacts file" })).toBeVisible();
  expect(page.url()).toBe(url);
  await check(page);

  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(colour).toBe(lightText);
  expect(page.url()).toBe(url);
});
