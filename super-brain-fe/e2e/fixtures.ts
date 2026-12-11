import { test as base, expect, type APIRequestContext, type Page } from "@playwright/test";
import { deflateSync } from "node:zlib";

export const PASSWORD = "E2e-test-password-123";

export interface Account {
  username: string;
  email: string;
}

/** Same-origin header the API's CSRF check expects from browsers. */
export function originHeaders(page: Page) {
  return { Origin: new URL(page.url() === "about:blank" ? BASE_URL : page.url()).origin };
}

const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3001";

function newAccount(): Account {
  const id = `e2e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return { username: id, email: `${id}@example.com` };
}

/**
 * A request that waits out the API's rate limits (auth: 10/min, account
 * deletion: 3/min per IP) instead of failing, so runs stay green and clean up
 * after themselves without weakening the limits.
 */
async function sendRespectingRateLimit(
  request: APIRequestContext,
  method: "post" | "delete",
  url: string,
  data: unknown,
  headers: Record<string, string>,
) {
  for (let attempt = 0; ; attempt++) {
    const res = await request[method](url, { headers, data });
    if (res.status() !== 429 || attempt >= 3) return res;
    const wait = Number(res.headers()["retry-after"]) || 30;
    await new Promise((r) => setTimeout(r, Math.min(wait, 65) * 1000));
  }
}

const postRespectingRateLimit = (request: APIRequestContext, url: string, data: unknown, headers: Record<string, string>) =>
  sendRespectingRateLimit(request, "post", url, data, headers);

/** Delete the signed-in account. Fails the test loudly rather than leaving accounts behind. */
async function deleteSignedInAccount(request: APIRequestContext, headers: Record<string, string>, password = PASSWORD) {
  const res = await sendRespectingRateLimit(request, "delete", "/api/v1/account", { password }, headers);
  if (!res.ok() && res.status() !== 401) throw new Error(`Could not delete e2e account (${res.status()}): ${await res.text()}`);
}

export async function signUp(page: Page): Promise<Account> {
  const account = newAccount();
  const res = await postRespectingRateLimit(page.request, "/api/v1/auth/signup", { ...account, password: PASSWORD }, originHeaders(page));
  expect(res.ok(), await res.text()).toBeTruthy();
  return account;
}

export async function signIn(page: Page, account: Account) {
  const res = await page.request.post("/api/v1/auth/signin", { headers: originHeaders(page), data: { identifier: account.username, password: PASSWORD } });
  expect(res.ok(), await res.text()).toBeTruthy();
}

export async function deleteAccount(page: Page, password = PASSWORD) {
  await deleteSignedInAccount(page.request, originHeaders(page), password);
}

/** Wait until the server has finished processing an item (ready or failed). */
export async function waitUntilProcessed(page: Page, id: string) {
  await expect
    .poll(async () => (await (await page.request.get(`/api/v1/content/${id}`)).json()).status, { timeout: 45_000 })
    .not.toBe("processing");
}

/** A valid tiny PNG, so the server's magic-byte check accepts it. */
export function tinyPng(): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(8, 0);
  ihdr.writeUInt32BE(8, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const raw = Buffer.concat(Array.from({ length: 8 }, () => Buffer.from([0, ...Array(8).fill([255, 0, 0]).flat()])));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

/**
 * Every test starts signed in to a throwaway account shared by its worker
 * (tests in a worker run one at a time); the account is deleted afterwards.
 * Sharing keeps sign-ups well under the API's auth rate limit.
 */
export const test = base.extend<{ account: Account }, { workerAccount: { account: Account; storageState: string } }>({
  workerAccount: [
    async ({ playwright }, provide, workerInfo) => {
      const origin = new URL(BASE_URL).origin;
      const request = await playwright.request.newContext({ baseURL: BASE_URL });
      const account = newAccount();
      const res = await postRespectingRateLimit(request, "/api/v1/auth/signup", { ...account, password: PASSWORD }, { Origin: origin });
      expect(res.ok(), await res.text()).toBeTruthy();
      const storageState = workerInfo.project.outputDir + `/.auth-worker-${workerInfo.workerIndex}.json`;
      await request.storageState({ path: storageState });
      await provide({ account, storageState });
      await deleteSignedInAccount(request, { Origin: origin });
      await request.dispose();
    },
    // Room to wait out the account-deletion rate limit during teardown.
    { scope: "worker", timeout: 180_000 },
  ],
  storageState: ({ workerAccount }, provide) => provide(workerAccount.storageState),
  account: ({ workerAccount }, provide) => provide(workerAccount.account),
});

/** Wait until nothing in the signed-in account is still processing. */
export async function waitUntilAllProcessed(page: Page) {
  await expect
    .poll(async () => (await (await page.request.get("/api/v1/content/stats")).json()).processing, { timeout: 45_000 })
    .toBe(0);
}

export const cardFor = (page: Page, id: string) => page.locator(`main a[href="/item/${id}"]`);
export { expect };
