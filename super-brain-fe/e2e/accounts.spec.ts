import { cardFor, deleteAccount, expect, originHeaders, PASSWORD, signIn, signUp, test } from "./fixtures";

test("signing out and in as someone else never shows the previous library", async ({ page }) => {
  test.setTimeout(180_000); // two sign-ups and two deletions may wait on rate limits
  await page.goto("/signin");
  await page.request.post("/api/v1/auth/signout", { headers: originHeaders(page) });
  const first = await signUp(page);
  const res = await page.request.post("/api/v1/content", {
    headers: originHeaders(page),
    data: { type: "note", extractedText: `First account's private note ${Date.now()}.` },
  });
  const { _id } = await res.json();
  await page.goto("/library");
  await expect(cardFor(page, _id)).toBeVisible();

  // Sign out through the UI (the account menu shows the username).
  await page.locator("aside:visible").getByRole("button", { name: /@example\.com/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/signin/);

  // Second account, signed in through the form.
  const second = await signUp(page);
  await page.request.post("/api/v1/auth/signout", { headers: originHeaders(page) });
  await page.goto("/signin");
  await page.getByLabel("Username or email").fill(second.username);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).toHaveURL(/\/library/);
  await expect(page.getByText(/your library is empty/i)).toBeVisible();
  await expect(cardFor(page, _id)).toHaveCount(0);

  await deleteAccount(page);
  await signIn(page, first);
  await deleteAccount(page);
});

test("a wrong password says so, instead of claiming the server is down", async ({ page }) => {
  // Regression: 401 replies to proxied POSTs used to surface as 502 "API unreachable".
  await page.goto("/signin");
  await page.request.post("/api/v1/auth/signout", { headers: originHeaders(page) });
  await page.goto("/signin");
  await page.getByLabel("Username or email").fill(`nobody${Date.now()}`);
  await page.getByLabel("Password").fill("definitely-wrong-password");
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Incorrect username/email or password" })).toBeVisible();
});
