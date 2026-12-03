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
    { name: "chromium", use: { ...devices["Desktop Chrome"], storageState: "e2e/.auth/user.json" }, dependencies: ["setup"], testIgnore: /visual|crash|mobile|phone-app/ },
    { name: "firefox", use: { ...devices["Desktop Firefox"], storageState: "e2e/.auth/user.json" }, dependencies: ["setup"], testIgnore: /visual|crash|mobile|phone-app/ },
    { name: "webkit", use: { ...devices["Desktop Safari"], storageState: "e2e/.auth/user.json" }, dependencies: ["setup"], testIgnore: /visual|crash|mobile|phone-app/ },
    // phones: a touch Android screen (Chromium) and an iPhone (WebKit)
    { name: "mobile", use: { ...devices["Pixel 7"], reducedMotion: "reduce", storageState: "e2e/.auth/user.json" }, dependencies: ["setup"], testMatch: /mobile/ },
    { name: "mobile-safari", use: { ...devices["iPhone 13"], reducedMotion: "reduce", storageState: "e2e/.auth/user.json" }, dependencies: ["setup"], testMatch: /mobile/ },
    // the phone app's web build, at phone size, against the same test server
    { name: "phone-app", use: { ...devices["Pixel 7"], baseURL: "http://localhost:8081" }, dependencies: ["setup"], testMatch: /phone-app/ },
    // slower / environment-sensitive suites: run nightly
    { name: "nightly", use: { ...devices["Desktop Chrome"], storageState: "e2e/.auth/user.json" }, dependencies: ["setup"], testMatch: /visual|crash/ },
  ],
  webServer: [{
    command: "bash e2e/start-stack.sh",
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    stdout: "ignore",
    stderr: "pipe",
  }, {
    // the phone app's web build (mobile/dist), with /api passed to the test server
    command: `API=http://127.0.0.1:${PORT} PORT=8081 node ../mobile/scripts/preview.mjs`,
    url: "http://localhost:8081",
    reuseExistingServer: false,
    timeout: 30_000,
    stdout: "ignore",
  }],
});
