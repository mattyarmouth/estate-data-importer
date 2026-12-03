import crypto from "node:crypto";
import fs from "node:fs";
import { card, checkScreen, EMAIL, expect, FIX, forgetSavedLayouts, newProject, PASSWORD, test, uploadFile } from "./helpers";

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
  await expect(page.getByText("Need your decision", { exact: true }).locator("..")).toContainText("10");
  await checkScreen(page);

  await card(page, "4 names don't look like real names").getByRole("button", { name: "Leave out – all" }).click();
  await card(page, /first name in 2 names/).getByRole("button", { name: "They're surname first – swap them – all" }).click();
  await card(page, /executors/).getByRole("button", { name: "Bring in as an organisation" }).click();
  await card(page, /payment card/).getByRole("button", { name: "Hide the card number (recommended)" }).click();

  // type a name in for the blank one, right on the card (bad names are refused with a reason)
  const noName = card(page, "1 contact has no name");
  await expect(noName.getByText("If you do nothing: these contacts won't be imported", { exact: false })).toBeVisible();
  await noName.getByRole("button", { name: "Type the correct name" }).click();
  await noName.getByLabel("Correct name").fill("TBC");
  await noName.getByRole("button", { name: "Save" }).click();
  await expect(noName.getByRole("alert")).toContainText("We still can't read that name safely");
  await noName.getByLabel("Correct name").fill("Mr Joe Bloggs");
  await noName.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved the corrected value" })).toBeVisible();
  await expect(card(page, "1 contact has no name")).toContainText("Decided: Type the correct name (1)");
  await checkScreen(page);

  const titles = card(page, /title but no name/);
  await titles.getByRole("button", { name: "Type the correct name" }).click();
  await titles.getByLabel("Correct name").fill("Mr & Mrs Green");
  await titles.getByRole("button", { name: "Save" }).click();
  await expect(card(page, /title but no name/)).toContainText("Decided: Type the correct name (1)");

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
  forgetSavedLayouts();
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
  await expect(page.getByText("Need your decision", { exact: true }).locator("..")).toContainText("6");
  await page.getByRole("button", { name: "Undo" }).first().click();
  await expect(page.getByText("Need your decision", { exact: true }).locator("..")).toContainText("10");
});

test("a fresh export from the same customer reuses earlier decisions", async ({ page }) => {
  await newProject(page, "Repeat Ltd");
  await uploadFile(page, "contacts_export.csv");
  await page.getByRole("button", { name: "Start processing" }).click();
  await card(page, "4 names don't look like real names").getByRole("button", { name: "Leave out – all" }).click();
  await expect(page.getByText("Need your decision", { exact: true }).locator("..")).toContainText("6");
  await page.getByRole("link", { name: /Repeat Ltd/ }).click();
  await uploadFile(page, "contacts_export.csv");
  await page.getByRole("button", { name: "Start processing" }).click();
  await expect(page.getByText("Need your decision", { exact: true }).locator("..")).toContainText("6");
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

test("review workflow: contact details, recommendations with reasons, fixes, review-all, bring back", async ({ page }) => {
  await newProject(page, "Review workflow Ltd");
  await uploadFile(page, "agency_contacts_export.csv");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Day first (31/01/2024)").check();
  await page.getByRole("button", { name: "Start processing" }).click();
  await expect(page.getByRole("heading", { name: "Needs your decision" })).toBeVisible();

  // every card shows who the contact is and what we recommend, with a reason and a preview
  const order = card(page, /first name in 1 name/);
  await expect(order.getByText(/Ref AG\d+ · row \d+/)).toBeVisible();
  await expect(order.getByText("'Taylor' is usually a surname and 'Grace' is usually a first name.")).toBeVisible();
  await expect(order.getByRole("button", { name: /They're surname first – swap them.*Grace Taylor/ })).toBeVisible();

  // warnings now have real actions: read the US date the other way round
  const date = card(page, /doesn't fit the date format/);
  await expect(date.getByRole("button", { name: /Read it the other way round.*25 December 2021/ })).toBeVisible();
  await date.getByRole("button", { name: /Read it the other way round/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Read it the other way round" })).toBeVisible();

  // type a correct value: a bad postcode is refused, a good one is saved
  const pc = card(page, /postcode isn't a valid UK postcode/);
  await pc.getByRole("button", { name: "Type the correct postcode" }).click();
  await pc.getByLabel("Type the correct postcode").fill("nonsense");
  await pc.getByRole("button", { name: "Save" }).click();
  await expect(pc.getByRole("alert")).toContainText("isn't a valid UK postcode");
  await pc.getByLabel("Type the correct postcode").fill("nr30 2ab");
  await pc.getByRole("button", { name: "Save" }).click();
  await expect(card(page, /postcode isn't a valid UK postcode/)).toContainText("Decided: Type the correct postcode (1)");

  // the duplicate shows the other contact; leaving it out lands in "Not being imported", then bring it back
  const dup = card(page, /might be a duplicate/);
  await expect(dup.getByText("Matches this contact")).toBeVisible();
  await dup.getByRole("button", { name: "Leave this copy out" }).click();
  const leftOut = page.locator("section", { has: page.getByRole("heading", { name: "Not being imported" }) });
  await expect(leftOut.getByText("Helen Marsh", { exact: false })).toBeVisible();
  await leftOut.getByRole("button", { name: "Bring back" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Brought back" })).toBeVisible();
  await checkScreen(page);

  // sort everything that's left in one go (rules, then AI), then undo the whole pass
  await page.getByRole("button", { name: /contacts for me/ }).click();
  await expect(page.getByRole("heading", { name: "What was sorted for you" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Undo everything from this pass" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByText(/Undone – .* need deciding again|nothing left to undo/)).toBeVisible();
});

test("AI sorting: rules first, then AI; an overview with reasons; check and undo the AI's decisions", async ({ page }) => {
  await newProject(page, "AI sorted Ltd");
  await uploadFile(page, "contacts_export.csv");
  await page.getByRole("button", { name: "Start processing" }).click();
  const start = page.getByRole("button", { name: /Sort [\d,]+ contacts for me/ });
  await expect(start).toBeVisible();
  await expect(page.getByText(/notes and card numbers are never sent/)).toBeVisible();
  await checkScreen(page);
  await start.click();
  const overview = page.getByRole("region", { name: "What was sorted for you" });
  await expect(overview).toBeVisible({ timeout: 30_000 });
  await expect(overview.getByText("Sorted by our rules").first()).toBeVisible();
  await checkScreen(page);

  // per problem type: what the AI did and why, and what it left
  await overview.getByRole("button", { name: /don't look like real names|Not a real name/ }).click();
  await expect(overview.getByText("The email shows the name.").first()).toBeVisible();
  await expect(overview.getByText(/It wasn't sure enough to decide on its own/).first()).toBeVisible();
  await overview.getByRole("button", { name: "Check the AI's decisions" }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg.getByRole("tab", { name: "By AI" })).toHaveAttribute("aria-selected", "true");
  await expect(dlg.getByText(/Decided by AI: Type the correct name/).first()).toBeVisible();
  await expect(dlg.getByText("Why the AI chose this:").first()).toBeVisible();
  await checkScreen(page);
  await dlg.getByRole("button", { name: "Close" }).click();

  // what's left shows the AI's suggestion, and it can be used with one click
  const junk = card(page, /don't look like real names|doesn't look like a real name/);
  await expect(junk.getByText(/AI suggests( instead)?: Leave out/).first()).toBeVisible();
  await expect(junk.getByRole("button", { name: /AI.s suggestion/ }).first()).toBeVisible();

  // undo just the AI's part
  await overview.getByRole("button", { name: "Undo the AI's decisions" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Undo", exact: true }).click();
  await expect(overview.getByText(/Undone – \d+ contacts? need/)).toBeVisible();
});

test("review all: search, select several and act on them together", async ({ page }) => {
  await newProject(page, "Bulk select Ltd");
  await uploadFile(page, "contacts_export.csv");
  await page.getByRole("button", { name: "Start processing" }).click();
  const junk = card(page, "4 names don't look like real names");
  await junk.getByRole("button", { name: "Review all 4" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Search by value, name or reference").fill("TBC");
  await dlg.getByRole("button", { name: "Search" }).click();
  await expect(dlg.locator("li")).toHaveCount(1);
  await dlg.getByLabel("Search by value, name or reference").fill("");
  await dlg.getByRole("button", { name: "Search" }).click();
  await expect(dlg.locator("ul > li")).toHaveCount(4);
  await checkScreen(page);
  await dlg.getByLabel("Select TBC").check();
  await dlg.getByLabel("Select test test").check();
  await dlg.getByRole("button", { name: "Leave out – selected" }).click();
  await expect(page.getByRole("status").filter({ hasText: "2 contacts will be left out" })).toBeVisible();
  await dlg.getByRole("tab", { name: "Decided" }).click();
  await expect(dlg.getByText("✓ Decided: Leave out")).toHaveCount(2);
});

test("finishing a project: confirm, files scheduled for deletion, no more uploads, reopen", async ({ page }) => {
  const name = await newProject(page, "Finishing customer");
  await page.getByRole("button", { name: "Mark as finished" }).click();
  const dialog = page.getByRole("dialog", { name: "Mark this project as finished?" });
  await expect(dialog).toContainText("deleted after 30 days");
  await checkScreen(page);
  await dialog.getByRole("button", { name: "Mark as finished" }).click();
  await expect(page.getByText("This project is finished")).toBeVisible();
  await expect(page.getByText(/will be deleted on/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Upload a contacts file" })).toBeHidden();
  await checkScreen(page);
  await page.getByRole("link", { name: "← All projects" }).click();
  await expect(page.getByRole("link", { name: new RegExp(name) })).toContainText("Finished");
  await page.getByRole("link", { name: new RegExp(name) }).click();
  await page.getByRole("button", { name: "Reopen this project" }).click();
  await expect(page.getByRole("heading", { name: "Upload a contacts file" })).toBeVisible();
});

test("phone app page: download or home-screen instructions, and a link to share", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Phone app", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Phone app" })).toBeVisible();
  const status = await (await page.request.get("/api/phone-app")).json();
  if (status.android) await expect(page.getByRole("link", { name: "Download for Android" })).toHaveAttribute("href", "/api/phone-app/android");
  else await expect(page.getByText("The Android app isn't ready to download yet")).toBeVisible();
  await expect(page.getByText("Add to Home Screen")).toBeVisible();
  await expect(page.getByRole("img", { name: /QR code/ }).first()).toBeVisible();
  await expect(page.getByText(/\/phone-app$/)).toBeVisible();
  await checkScreen(page);
});

test("a lost phone can be signed out from the website", async ({ page, playwright, baseURL }) => {
  // a phone signs in the way the app does: a token, named after the phone
  const phone = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { "X-Requested-With": "importer" } });
  const name = `Test Pixel ${Date.now() % 100000}`;
  const { token } = await (await phone.post("/api/auth/login", { data: { email: EMAIL, password: PASSWORD, app: true, device_name: name } })).json();
  const asPhone = { headers: { Authorization: `Bearer ${token}` } };
  expect((await phone.get("/api/auth/me", asPhone)).status()).toBe(200);

  await page.goto("/phone-app");
  const row = page.getByRole("listitem").filter({ hasText: name });
  await expect(row).toContainText("Phone app · last used just now");
  await expect(page.getByRole("listitem").filter({ hasText: "This device" })).toBeVisible();
  await checkScreen(page);
  await row.getByRole("button", { name: "Sign out" }).click();
  const dialog = page.getByRole("dialog", { name: `Sign out ${name}?` });
  await expect(dialog).toContainText("will need your email and password");
  await dialog.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByText(`${name}: Signed out.`)).toBeVisible();
  await expect(row).toHaveCount(0);
  expect((await phone.get("/api/auth/me", asPhone)).status()).toBe(401);
  await phone.dispose();
});
