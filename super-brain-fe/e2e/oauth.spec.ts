import { test as base, expect } from "@playwright/test";

/**
 * Sign-in UI for Google/GitHub. The real provider round-trip needs real OAuth
 * credentials, so these tests stub the server's feature flags and check the
 * buttons, start URLs and error messages. (The server-side flow is covered by
 * the backend unit tests.)
 */
const test = base.extend({
  page: async ({ page }, provide) => {
    await page.route("**/api/v1/health/features", async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...(await res.json()), oauth: ["google", "github"] } });
    });
    await provide(page);
  },
});

test("sign-in offers configured providers with safe start links", async ({ page }) => {
  await page.goto("/signin?next=%2Flibrary%3Ftype%3Dpdf");
  const google = page.getByRole("link", { name: "Continue with Google" });
  const github = page.getByRole("link", { name: "Continue with GitHub" });
  await expect(google).toBeVisible();
  await expect(github).toBeVisible();
  expect(await google.getAttribute("href")).toBe("/api/v1/auth/oauth/google/start?next=%2Flibrary%3Ftype%3Dpdf");
  expect(await github.getAttribute("href")).toBe("/api/v1/auth/oauth/github/start?next=%2Flibrary%3Ftype%3Dpdf");
});

test("an unsafe next is never passed to the provider", async ({ page }) => {
  await page.goto("/signin?next=https%3A%2F%2Fevil.example");
  expect(await page.getByRole("link", { name: "Continue with Google" }).getAttribute("href")).toBe("/api/v1/auth/oauth/google/start?next=%2Flibrary");
});

test("explains why a provider sign-in was refused", async ({ page }) => {
  await page.goto("/signin?error=email_in_use&provider=google");
  // (Next.js also renders a hidden role="alert" route announcer, so match by text.)
  await expect(page.getByRole("alert").filter({ hasText: "Sign in with your password (or reset it" })).toBeVisible();
});

test("no buttons when the server has no providers", async ({ page }) => {
  await page.unroute("**/api/v1/health/features");
  await page.route("**/api/v1/health/features", async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), oauth: [] } });
  });
  await page.goto("/signin");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Continue with/ })).toHaveCount(0);
});
