import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT || 8010);

export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000,
  expect: { timeout: 30_000, toHaveScreenshot: { maxDiffPixelRatio: 0.02 } },
  fullyParallel: false,
  workers: 1, // tests share one worker process (the crash test restarts it)
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    { name: "chromium", use: { ...devices["Desktop Chrome"], storageState: "e2e/.auth/user.json" }, dependencies: ["setup"], testIgnore: /visual|crash|mobile/ },
    { name: "firefox", use: { ...devices["Desktop Firefox"], storageState: "e2e/.auth/user.json" }, dependencies: ["setup"], testIgnore: /visual|crash|mobile/ },
    { name: "webkit", use: { ...devices["Desktop Safari"], storageState: "e2e/.auth/user.json" }, dependencies: ["setup"], testIgnore: /visual|crash|mobile/ },
    // phones: a touch Android screen (Chromium) and an iPhone (WebKit)
    { name: "mobile", use: { ...devices["Pixel 7"], reducedMotion: "reduce", storageState: "e2e/.auth/user.json" }, dependencies: ["setup"], testMatch: /mobile/ },
    { name: "mobile-safari", use: { ...devices["iPhone 13"], reducedMotion: "reduce", storageState: "e2e/.auth/user.json" }, dependencies: ["setup"], testMatch: /mobile/ },
    // slower / environment-sensitive suites: run nightly
    { name: "nightly", use: { ...devices["Desktop Chrome"], storageState: "e2e/.auth/user.json" }, dependencies: ["setup"], testMatch: /visual|crash/ },
  ],
  webServer: {
    command: "bash e2e/start-stack.sh",
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
