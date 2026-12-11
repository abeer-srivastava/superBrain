import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests against a running stack (API + web app).
 *   Local:  start the API and `npm run dev`, then `npm run test:e2e`.
 *   E2E_BASE_URL overrides the app address; PW_CHANNEL=chrome uses installed Chrome.
 * Each test signs up its own throwaway account and deletes it afterwards.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3001",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], channel: process.env.PW_CHANNEL || undefined } }],
});
