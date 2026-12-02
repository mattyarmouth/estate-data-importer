import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
import os from "node:os";
import { expect, newProject, test } from "./helpers";

const ROOT = path.join(HERE, "..", "..");
const PY = process.env.PYTHON || path.join(ROOT, ".venv", "bin", "python");

test("crash recovery: stop the worker mid-run, restart it, and the result is identical to an uninterrupted run", async ({ page }) => {
  test.setTimeout(300_000);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e2e-big-"));
  execSync(`${PY} ${path.join(ROOT, "sample-data", "generate_sample_data.py")} --contacts 60000 --seed 9 --out ${dir}`);
  const big = path.join(dir, "contacts_export.csv");

  const runOnce = async (crash: boolean) => {
    await newProject(page, crash ? "Crash Ltd" : "Control Ltd");
    await page.locator("#file-input").setInputFiles(big);
    await page.waitForURL(/\/files\/\d+/);
    await page.getByRole("button", { name: "Start processing" }).click();
    const bar = page.getByRole("progressbar", { name: "Processing rows" });
    await expect(bar).toBeVisible();
    if (crash) {
      // wait until some rows are done, then kill the worker hard
      await expect.poll(async () => Number(await bar.getAttribute("aria-valuenow")), { timeout: 60_000 }).toBeGreaterThan(0);
      execSync("kill -9 $(cat /tmp/importer-e2e-worker.pid)");
      const stuckAt = Number(await bar.getAttribute("aria-valuenow"));
      expect(stuckAt).toBeLessThan(100);
      await page.waitForTimeout(3000);
      execSync(`bash ${path.join(HERE, "restart-worker.sh")}`);
    }
    await expect(page.getByRole("heading", { name: "Needs your decision" })).toBeVisible({ timeout: 180_000 });
    await page.getByRole("button", { name: "Create import files" }).click();
    await page.getByRole("button", { name: "Create files anyway" }).click();
    await expect(page.getByText("Your import files are ready")).toBeVisible({ timeout: 120_000 });
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download Import file" }).click()]);
    return fs.readFileSync(await download.path(), "utf-8").replace(/,"P\d+-F\d+-R\d+-\d+"\r\n/g, ',"BATCH"\r\n');
  };

  const crashed = await runOnce(true);
  const control = await runOnce(false);
  expect(crashed.length).toBeGreaterThan(1_000_000);
  expect(crashed === control, "crashed run output differs from the uninterrupted run").toBe(true);
});
