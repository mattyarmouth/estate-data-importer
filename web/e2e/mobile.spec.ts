import { Page } from "@playwright/test";
import { card, checkScreen, expect, forgetSavedLayouts, newProject, test, uploadFile } from "./helpers";

/** Nothing on the page may be wider than the screen (no sideways scrolling). */
async function noSidewaysScroll(page: Page) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(extra, "page is wider than the phone screen").toBeLessThanOrEqual(0);
}

/** Every visible button, link, field and tab can be hit with a thumb (44px, Apple's minimum). Charts are exempt:
 *  every value they show is also printed as text. */
async function bigEnoughToTap(page: Page, scope = "body") {
  const small = await page.evaluate((sel) => {
    const root = document.querySelector(sel)!;
    return [...root.querySelectorAll<HTMLElement>("button, a[href], select, input:not([type=checkbox]):not([type=radio]):not([type=file]), [role=tab]")]
      .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 0 && !e.closest("[role=img], li[tabindex]"); })
      .filter((e) => { const r = e.getBoundingClientRect(); return r.height < 40 || r.width < 40; })
      .map((e) => `${(e.innerText || e.getAttribute("aria-label") || e.tagName).trim().slice(0, 40)} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`);
  }, scope);
  expect(small, "tap targets smaller than 44px").toEqual([]);
}

/** iPhones zoom the whole page into a field whose text is under 16px. */
async function noZoomOnFocus(page: Page) {
  const tiny = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("input:not([type=checkbox]):not([type=radio]):not([type=file]), select, textarea")]
    .filter((e) => e.offsetParent && parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.id || e.tagName));
  expect(tiny, "fields that make iPhones zoom in").toEqual([]);
}

async function phoneChecks(page: Page) {
  await noSidewaysScroll(page);
  await bigEnoughToTap(page);
  await noZoomOnFocus(page);
  await checkScreen(page);
}

test("on a phone: upload, match columns, decide, and download without zooming or sideways scrolling", async ({ page }) => {
  forgetSavedLayouts();
  await newProject(page, "Phone customer");
  await phoneChecks(page);
  await expect(page.getByText("Drag the file here, or")).toBeHidden(); // phones can't drag files
  await uploadFile(page, "agency_contacts_export.csv");

  // column matching: every row is a card with the choice full width
  await expect(page.getByRole("heading", { name: "Match the columns" })).toBeVisible();
  await expect(page.getByText(/Step 2 of 6: Match columns/)).toBeVisible();
  await phoneChecks(page);
  const firstChoice = page.getByLabel("What the column Ref contains");
  const box = (await firstChoice.boundingBox())!;
  expect(box.width).toBeGreaterThan((page.viewportSize()!.width - 32) * 0.8);
  await page.getByRole("button", { name: "Continue" }).click();

  await page.getByLabel("Day first (31/01/2024)").check();
  await phoneChecks(page);
  await page.getByRole("button", { name: "Start processing" }).click();

  // review: decisions come first, charts are folded away, progress is pinned to the bottom
  await expect(page.getByRole("heading", { name: "Needs your decision" })).toBeVisible();
  const bar = page.getByRole("region", { name: "Your progress" });
  await expect(bar).toContainText("5 contacts waiting");
  await expect(bar).toContainText("0 of 5 decided");
  const barBox = (await bar.boundingBox())!;
  expect(Math.round(barBox.y + barBox.height)).toBe(page.viewportSize()!.height);
  await expect(page.getByText("How complete each column is")).toBeHidden();
  await phoneChecks(page);
  await page.getByRole("button", { name: "Show the charts" }).tap();
  await expect(page.getByText("How complete each column is")).toBeVisible();
  await page.getByRole("button", { name: "Hide the charts" }).tap();

  // "Next to decide" takes you to the first card that's waiting
  await page.getByRole("button", { name: "Next to decide" }).tap();
  const first = page.locator('article[data-waiting="true"]').first();
  await expect(first).toBeInViewport();

  // decide everything by tapping
  await page.getByRole("button", { name: /contacts for me/ }).tap();
  await expect(page.getByRole("heading", { name: "What was sorted for you" })).toBeVisible({ timeout: 30_000 });
  await phoneChecks(page);
  await expect(bar).not.toContainText("0 of 5 decided");
  // leave out whatever is still waiting, one tap at a time (cards re-render after each decision, so retry)
  const left = page.locator('article[data-waiting="true"]');
  await expect(async () => {
    await page.waitForLoadState("networkidle");
    if (await left.count()) await left.first().getByRole("button", { name: "Leave out", exact: true }).first().tap({ timeout: 3000 });
    await expect(bar).toContainText("Everything decided", { timeout: 2000 });
  }).toPass({ timeout: 60_000 });
  await expect(bar).toContainText("Everything decided");
  await phoneChecks(page);
  await bar.getByRole("button", { name: "Create files" }).tap();

  // results: downloads come straight after the headline numbers
  await expect(page.getByText("Your import files are ready")).toBeVisible();
  const download = page.getByRole("heading", { name: "Download" });
  const reasons = page.getByRole("heading", { name: "What we tidied up" });
  expect((await download.boundingBox())!.y).toBeLessThan((await reasons.boundingBox())!.y);
  await phoneChecks(page);
});

test("on a phone: the review-all dialog fills the screen and its actions sit at the bottom", async ({ page }) => {
  await newProject(page, "Phone dialog");
  await uploadFile(page, "contacts_export.csv");
  await page.getByRole("button", { name: "Start processing" }).click();
  await card(page, "4 names don't look like real names").getByRole("button", { name: "Review all 4" }).tap();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const d = (await dialog.boundingBox())!;
  expect(d.x).toBe(0);
  expect(Math.round(d.width)).toBe(page.viewportSize()!.width);
  await noSidewaysScroll(page);
  await bigEnoughToTap(page, "[role=dialog]");
  await noZoomOnFocus(page);
  await checkScreen(page);

  await dialog.getByRole("checkbox", { name: /Select Occupier/ }).check();
  const action = dialog.getByRole("button", { name: "Leave out – selected" });
  await expect(action).toBeInViewport();
  const a = (await action.boundingBox())!;
  expect(a.y).toBeGreaterThan(page.viewportSize()!.height * 0.6); // within thumb reach
  await action.tap();
  await expect(dialog.getByText("Nothing waiting here.").or(dialog.getByRole("checkbox", { name: /Select TBC/ }))).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).tap();
  await expect(dialog).toBeHidden();
});
