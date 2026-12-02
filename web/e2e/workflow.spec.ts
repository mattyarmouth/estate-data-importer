import crypto from "node:crypto";
import fs from "node:fs";
import { card, checkScreen, expect, FIX, newProject, test, uploadFile } from "./helpers";

const normaliseBatch = (csv: string) => csv.replace(/"[^"]*"\r\n/g, (m) => m).replace(/,"P\d+-F\d+-R\d+-\d+"\r\n/g, ',"BATCH"\r\n');

test("happy path: upload → recognised layout → review every decision → download matches the golden file", async ({ page }) => {
  await newProject(page, "Harbour View Lettings");
  await checkScreen(page);
  await uploadFile(page, "contacts_export.csv");

  // recognised layout skips column matching
  await expect(page.getByText("What we worked out")).toBeVisible();
  await expect(page.getByText(/We recognised this layout/)).toBeVisible();
  await expect(page.getByText(/Dates in 'Created' are written day first/)).toBeVisible();
  await checkScreen(page);
  await page.getByRole("button", { name: "Start processing" }).click();

  await expect(page.getByRole("heading", { name: "Needs your decision" })).toBeVisible();
  await expect(page.getByText("Need your decision").locator("..")).toContainText("10");
  await checkScreen(page);

  await card(page, "4 names don't look like real names").getByRole("button", { name: "Leave out – all" }).click();
  await card(page, /first name in 2 names/).getByRole("button", { name: "They're surname first – swap them – all" }).click();
  await card(page, /executors/).getByRole("button", { name: "Bring in as an organisation" }).click();
  await card(page, /payment card/).getByRole("button", { name: "Hide the card number (recommended)" }).click();

  // type a name in for the blank one
  await card(page, "1 contact has no name").getByRole("button", { name: "Look at it" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Type the correct name" }).click();
  await dialog.getByLabel("Correct name").fill("TBC");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert")).toContainText("We still can't read that name safely");
  await dialog.getByLabel("Correct name").fill("Mr Joe Bloggs");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByText("Type the correct name: Mr Joe Bloggs")).toBeVisible();
  await checkScreen(page);
  await page.keyboard.press("Escape");

  await card(page, /title but no name/).getByRole("button", { name: "Look at it" }).click();
  await dialog.getByRole("button", { name: "Type the correct name" }).click();
  await dialog.getByLabel("Correct name").fill("Mr & Mrs Green");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByText("Type the correct name: Mr & Mrs Green")).toBeVisible();
  await page.keyboard.press("Escape");

  await expect(page.getByText("Nothing is waiting for you. You can create the import files.")).toBeVisible();
  await page.getByRole("button", { name: "Create import files" }).click();

  await expect(page.getByText("Your import files are ready")).toBeVisible();
  await expect(page.getByText("The numbers add up")).toBeVisible();
  await checkScreen(page);

  const fileId = page.url().match(/files\/(\d+)/)![1];
  const info = await (await page.request.get(`/api/files/${fileId}`)).json();
  const results = await (await page.request.get(`/api/runs/${info.run.id}/results`)).json();
  expect(results.export.counts).toMatchObject({ rows_in: 1000, imported: 996, not_imported: 4 });

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Download Import file" }).click(),
  ]);
  const body = fs.readFileSync(await download.path());
  // checksum shown in the manifest matches what the browser downloaded
  const importFile = results.export.files.find((f: any) => f.kind === "import");
  expect(crypto.createHash("sha256").update(body).digest("hex")).toBe(importFile.sha256);
  // byte-for-byte identical to the golden file (apart from the batch id)
  const expected = fs.readFileSync(FIX("expected_contacts_import.csv"), "utf-8");
  expect(normaliseBatch(body.toString("utf-8"))).toBe(expected);
});

test("explain a record and report a problem", async ({ page }) => {
  await newProject(page, "Explain Ltd");
  await uploadFile(page, "contacts_export.csv");
  await page.getByRole("button", { name: "Start processing" }).click();
  await expect(page.getByRole("heading", { name: "Needs your decision" })).toBeVisible();
  await card(page, /first name in 2 names/).getByRole("button", { name: "They're surname first – swap them – all" }).click();
  await page.getByRole("link", { name: /Explain Ltd/ }).click();
  await page.getByRole("link", { name: "Find a record" }).click();
  await page.getByLabel("Name, reference, email or postcode").fill("Taylor Grace");
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("button", { name: /Taylor Grace/ }).click();
  // line 206, not 205: an earlier contact has a notes field that spans two lines
  await expect(page.getByText(/row 204 \(line 206 of the file\)/)).toBeVisible();
  await expect(page.getByText("Will be imported")).toBeVisible();
  await expect(page.getByText("you chose: They're surname first – swap them")).toBeVisible();
  const finalCard = page.locator("section", { hasText: "In the import file" });
  const field = (name: string) => finalCard.locator("div", { has: page.locator("dt", { hasText: new RegExp(`^${name}$`) }) }).locator("dd");
  await expect(field("FirstName1")).toHaveText("Grace");
  await expect(field("LastName1")).toHaveText("Taylor");
  await checkScreen(page);

  await page.getByRole("button", { name: "Something looks wrong with this record" }).click();
  await page.getByLabel("What looks wrong?").fill("Just checking the feedback button works");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(/we've sent this to the team/)).toBeVisible();
});

test("unknown layout: match columns, remember them, and the next file skips matching", async ({ page }) => {
  await newProject(page, "Swapped Ltd");
  await uploadFile(page, "swapped_name_columns.csv");
  await expect(page.getByRole("heading", { name: "Match the columns" })).toBeVisible();
  await checkScreen(page);
  await expect(page.getByLabel("What the column Forename contains")).toHaveValue("first_name");
  await page.getByLabel("Remember this for other files from the same system").check();
  await page.getByLabel("Name of the old system").fill(`Swapped CRM ${Date.now()}`);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText(/columns look swapped/)).toBeVisible();
  await page.getByRole("button", { name: "Start processing" }).click();
  await expect(page.getByText("Nothing is waiting for you")).toBeVisible();

  await page.getByRole("link", { name: /Swapped Ltd/ }).click();
  await uploadFile(page, "swapped_name_columns.csv");
  await expect(page.getByText(/We recognised this layout/)).toBeVisible();
});

test("ambiguous dates: the answer changes the output", async ({ page }) => {
  await newProject(page, "Dates Ltd");
  await uploadFile(page, "ambiguous_dates.csv");
  await expect(page.getByRole("heading", { name: "Match the columns" })).toBeVisible();
  await expect(page.getByLabel("What the column Created contains")).toHaveValue("created_date");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("One thing to confirm")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start processing" })).toBeDisabled();
  await checkScreen(page);
  await page.getByLabel("No, month first (American style)").check();
  await page.getByRole("button", { name: "Start processing" }).click();
  await expect(page.getByText("Nothing is waiting for you")).toBeVisible();
  await page.getByRole("link", { name: /Dates Ltd/ }).click();
  await page.getByRole("link", { name: "Find a record" }).click();
  await page.getByLabel("Name, reference, email or postcode").fill("C1");
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("button", { name: /C1 ·/ }).first().click();
  // "01/02/2020" read month-first = 2 January 2020
  await expect(page.locator("section", { hasText: "In the import file" }).getByText("02/01/2020")).toBeVisible();
});

test("undo a decision", async ({ page }) => {
  await newProject(page, "Undo Ltd");
  await uploadFile(page, "contacts_export.csv");
  await page.getByRole("button", { name: "Start processing" }).click();
  await card(page, "4 names don't look like real names").getByRole("button", { name: "Leave out – all" }).click();
  await expect(page.getByText("Need your decision").locator("..")).toContainText("6");
  await page.getByRole("button", { name: "Undo" }).first().click();
  await expect(page.getByText("Need your decision").locator("..")).toContainText("10");
});

test("a fresh export from the same customer reuses earlier decisions", async ({ page }) => {
  await newProject(page, "Repeat Ltd");
  await uploadFile(page, "contacts_export.csv");
  await page.getByRole("button", { name: "Start processing" }).click();
  await card(page, "4 names don't look like real names").getByRole("button", { name: "Leave out – all" }).click();
  await expect(page.getByText("Need your decision").locator("..")).toContainText("6");
  await page.getByRole("link", { name: /Repeat Ltd/ }).click();
  await uploadFile(page, "contacts_export.csv");
  await page.getByRole("button", { name: "Start processing" }).click();
  await expect(page.getByText("Need your decision").locator("..")).toContainText("6");
  await expect(card(page, "4 names don't look like real names")).toContainText("Decided: Leave out (4)");
});

test("creating files with decisions outstanding warns first and lists the rest as not imported", async ({ page }) => {
  await newProject(page, "Partial Ltd");
  await uploadFile(page, "contacts_export.csv");
  await page.getByRole("button", { name: "Start processing" }).click();
  await page.getByRole("button", { name: "Create import files" }).click();
  await expect(page.getByRole("dialog")).toContainText("10 contacts won't be in the import file yet");
  await page.getByRole("button", { name: "Create files anyway" }).click();
  await expect(page.getByText("10 still waiting for your decision")).toBeVisible();
  await page.getByRole("button", { name: "Change decisions and create again" }).click();
  await expect(page.getByRole("heading", { name: "Needs your decision" })).toBeVisible();
});

for (const [fixture, message] of [
  ["unclosed_quote.csv", "a quote mark (\") is never closed"],
  ["binary.csv", "doesn't look like a text or spreadsheet file"],
  ["empty.csv", "This file is empty."],
] as const) {
  test(`damaged file (${fixture}) gets a friendly message and a next step`, async ({ page }) => {
    await newProject(page, "Damaged Ltd");
    await uploadFile(page, fixture);
    await expect(page.getByRole("heading", { name: "We couldn't finish this file" })).toBeVisible();
    await expect(page.getByRole("alert")).toContainText(message);
    await expect(page.getByText("Ask the customer for a fresh export")).toBeVisible();
    await checkScreen(page);
  });
}

test("closing the tab during processing doesn't stop it", async ({ page, context }) => {
  await newProject(page, "Tab Ltd");
  await uploadFile(page, "contacts_export.csv");
  const url = page.url();
  await page.getByRole("button", { name: "Start processing" }).click();
  await page.close();
  const again = await context.newPage();
  await again.goto(url);
  await expect(again.getByRole("heading", { name: "Needs your decision" })).toBeVisible();
});
