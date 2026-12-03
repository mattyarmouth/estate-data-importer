import { expect, Page, test as base } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
const HERE = path.dirname(fileURLToPath(import.meta.url));

export const FIX = (name: string) => path.join(HERE, "fixtures", name);
export const EMAIL = "onboarding@example.com";
export const PASSWORD = "correct horse battery";

/** Fails the test if the browser logs an error (expected 401s from 'am I signed in?' checks are ignored). */
export const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error" && !/status of (401|409|422)/.test(m.text())) errors.push(m.text());
    });
    page.on("pageerror", (e) => errors.push(e.message));
    await use(errors);
    expect(errors, "browser console errors").toEqual([]);
  }, { auto: true }],
});
export { expect };

let counter = 0;
export async function newProject(page: Page, name = "Test customer") {
  const unique = `${name} ${Date.now()}-${++counter}`;
  await page.goto("/");
  await page.getByLabel("Customer name").fill(unique);
  await page.getByLabel(/Their old system/).fill("OldCRM");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { name: unique })).toBeVisible();
  return unique;
}

/** Each browser runs the same tests against one database, so a layout saved by an earlier run would make the
 *  next one skip column matching. Tests that expect to match columns start by forgetting saved layouts. */
export function forgetSavedLayouts() {
  const url = process.env.E2E_DATABASE_URL || "postgresql+psycopg://postgres@localhost:5432/importer_e2e";
  execFileSync("psql", ["-h", "localhost", "-U", "postgres", "-q", "-d", url.split("/").pop()!, "-c", "DELETE FROM recipes"]);
}

export async function uploadFile(page: Page, fixture: string) {
  await page.locator("#file-input").setInputFiles(FIX(fixture));
  await page.waitForURL(/\/files\/\d+/);
}

/** Every screen must pass automated accessibility checks and never show engine jargon. */
export async function checkScreen(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id}: ${v.help} – ${v.nodes.slice(0, 3).map((n) => n.target.join(" ") + " " + (n.failureSummary || "").split("\n").slice(-1)[0]).join(" | ")}`), "accessibility violations").toEqual([]);
  const text = await page.locator("body").innerText();
  expect(text, "issue codes visible to users").not.toMatch(/\b[A-Z]{3,}(?:_[A-Z]+)+\b/);
  expect(text, "rule ids visible to users").not.toMatch(/[A-Z]+\.[A-Z_]+@\d/);
  expect(text, "card numbers visible").not.toMatch(/4111[ -]?1111[ -]?1111[ -]?1111/);
}

export function card(page: Page, title: RegExp | string) {
  return page.getByRole("article", { name: title });
}
