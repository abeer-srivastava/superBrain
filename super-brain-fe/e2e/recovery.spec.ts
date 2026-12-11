import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { cardFor, deleteAccount, expect, originHeaders, PASSWORD, signUp, test } from "./fixtures";

/**
 * Email verification and password reset, following the real emailed links.
 * Needs the API started with MAIL_OUTBOX_DIR (development only) and the same
 * folder passed here as E2E_MAIL_OUTBOX; skipped otherwise.
 */
const OUTBOX = process.env.E2E_MAIL_OUTBOX;
test.skip(!OUTBOX, "Set E2E_MAIL_OUTBOX to the API's MAIL_OUTBOX_DIR to run email flows");

interface Mail {
  to: string;
  subject: string;
  text: string;
}

async function mailsTo(to: string): Promise<Mail[]> {
  const files = (await readdir(OUTBOX!).catch(() => [] as string[])).filter((f) => f.endsWith(".json")).sort();
  const mails = await Promise.all(files.map(async (f) => JSON.parse(await readFile(join(OUTBOX!, f), "utf8")) as Mail));
  return mails.filter((m) => m.to === to);
}

async function waitForMail(to: string, subject: RegExp): Promise<Mail> {
  let found: Mail | undefined;
  await expect.poll(async () => (found = (await mailsTo(to)).reverse().find((m) => subject.test(m.subject))), { timeout: 15_000 }).toBeTruthy();
  return found!;
}

/** The emailed link, rewritten to whatever address the tests run against. */
function linkIn(mail: Mail, baseURL: string) {
  const url = new URL(/https?:\/\/\S+#token=[\w-]+/.exec(mail.text)![0]);
  expect(url.search).toBe(""); // the token rides in the fragment, never the query
  return new URL(url.pathname + url.hash, baseURL).toString();
}

test.describe("email flows", () => {
  test.setTimeout(180_000); // own sign-ups and deletions may wait on rate limits

  test("sign-up sends a confirmation link that confirms the email on click", async ({ page, baseURL }) => {
    await page.goto("/signin");
    await page.request.post("/api/v1/auth/signout", {
      headers: originHeaders(page),
    });
    const account = await signUp(page);
    await page.goto("/library");
    await expect(page.getByText(`Please confirm ${account.email}`)).toBeVisible();

    const mail = await waitForMail(account.email, /confirm your email/i);
    await page.goto(linkIn(mail, baseURL!));
    await expect(page).toHaveURL(/\/verify-email$/); // token removed from the address bar
    await page.getByRole("button", { name: "Confirm my email" }).click();
    await expect(page.getByRole("heading", { name: "Email confirmed" })).toBeVisible();
    expect((await (await page.request.get("/api/v1/auth/me")).json()).user.emailVerified).toBe(true);

    // The link is single-use. (Leave first: same-path links only change the fragment, which doesn't reload the page.)
    await page.goto("/signin");
    await page.goto(linkIn(mail, baseURL!));
    await page.getByRole("button", { name: "Confirm my email" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "invalid or has expired" })).toBeVisible();
    await deleteAccount(page);
  });

  test("forgot password: same answer for unknown emails, and the reset link works once", async ({ page, baseURL }) => {
    await page.goto("/signin");
    await page.request.post("/api/v1/auth/signout", {
      headers: originHeaders(page),
    });
    const account = await signUp(page);
    const newPassword = "Brand-new-password-456";
    try {
      const note = await (
        await page.request.post("/api/v1/content", {
          headers: originHeaders(page),
          data: {
            type: "note",
            extractedText: `Reset test note ${Date.now()}.`,
          },
        })
      ).json();
      const oldSession = (await page.context().cookies()).find((c) => c.name === "sb_session")!;
      await page.request.post("/api/v1/auth/signout", {
        headers: originHeaders(page),
      });

      // Unknown email: identical response, and nothing is sent.
      const ghost = `ghost${Date.now()}@example.com`;
      await page.goto("/forgot-password");
      await page.getByLabel("Email").fill(ghost);
      await page.getByRole("button", { name: "Send reset link" }).click();
      await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();

      // Real account.
      await page.getByRole("button", { name: "Use a different email" }).click();
      await page.getByLabel("Email").fill(account.email);
      await page.getByRole("button", { name: "Send reset link" }).click();
      await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
      const mail = await waitForMail(account.email, /reset your/i);
      expect(await mailsTo(ghost)).toHaveLength(0);

      await page.goto(linkIn(mail, baseURL!));
      await expect(page).toHaveURL(/\/reset-password$/);
      await page.getByLabel("New password", { exact: true }).fill(newPassword);
      await page.getByLabel("Confirm new password").fill(newPassword);
      await page.getByRole("button", { name: "Set new password" }).click();
      await expect(page).toHaveURL(/\/library/);
      await expect(cardFor(page, note._id)).toBeVisible();

      // Sessions from before the reset are revoked; old password no longer works; new one does.
      const ctx = await page.context().browser()!.newContext({ baseURL });
      await ctx.addCookies([{ ...oldSession }]);
      expect((await ctx.request.get("/api/v1/auth/me")).status()).toBe(401);
      expect(
        (
          await ctx.request.post("/api/v1/auth/signin", {
            headers: { Origin: new URL(baseURL!).origin },
            data: { identifier: account.username, password: PASSWORD },
          })
        ).status(),
      ).toBe(401);
      expect(
        (
          await ctx.request.post("/api/v1/auth/signin", {
            headers: { Origin: new URL(baseURL!).origin },
            data: { identifier: account.username, password: newPassword },
          })
        ).ok(),
      ).toBe(true);
      await ctx.close();

      // A reset also proves inbox ownership, and sends a security notice.
      expect((await (await page.request.get("/api/v1/auth/me")).json()).user.emailVerified).toBe(true);
      await waitForMail(account.email, /password was changed/i);

      // The reset link can't be reused.
      await page.goto("/signin");
      await page.goto(linkIn(mail, baseURL!));
      await page.getByLabel("New password", { exact: true }).fill("Another-password-789");
      await page.getByLabel("Confirm new password").fill("Another-password-789");
      await page.getByRole("button", { name: "Set new password" }).click();
      await expect(page.getByRole("alert").filter({ hasText: "invalid or has expired" })).toBeVisible();
    } finally {
      // Clean up even if an assertion failed: sign in with whichever password is current, then delete.
      const origin = originHeaders(page);
      for (const password of [newPassword, PASSWORD]) {
        const res = await page.request.post("/api/v1/auth/signin", {
          headers: origin,
          data: { identifier: account.username, password },
        });
        if (res.ok()) {
          await deleteAccount(page, password);
          break;
        }
      }
    }
  });
});
