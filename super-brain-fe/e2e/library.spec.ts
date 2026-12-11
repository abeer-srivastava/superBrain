import { cardFor, expect, originHeaders, test, tinyPng, waitUntilAllProcessed, waitUntilProcessed } from "./fixtures";

test.describe("library stays current without reloading", () => {
  test("a captured note appears immediately", async ({ page, account }) => {
    void account;
    await page.goto("/library");
    const capture = page.getByLabel("Capture a link or note");
    await capture.fill(`Notes on spaced repetition ${Date.now()}: review at growing intervals.`);
    const created = page.waitForResponse((r) => r.url().endsWith("/api/v1/content") && r.request().method() === "POST");
    await page.getByRole("button", { name: /save note/i }).click();
    const { _id } = await (await created).json();
    await expect(cardFor(page, _id)).toBeVisible();
  });

  test("an uploaded image appears immediately", async ({ page, account }) => {
    void account;
    await page.goto("/library");
    const uploaded = page.waitForResponse((r) => r.url().endsWith("/api/v1/content/upload"));
    await page.locator('input[type="file"]').setInputFiles({ name: "red.png", mimeType: "image/png", buffer: tinyPng() });
    const res = await uploaded;
    expect(res.status()).toBe(201);
    const { _id } = await res.json();
    await expect(cardFor(page, _id)).toBeVisible();
    await expect(page.getByText("Saved red.png")).toBeVisible();
  });

  test("an item saved elsewhere (another tab or device) shows up live", async ({ page, account }) => {
    void account;
    await page.goto("/library");
    await expect(page.getByLabel("Capture a link or note")).toBeVisible();
    // Give the live stream a moment to connect, then save outside this page.
    await page.waitForTimeout(1500);
    const res = await page.request.post("/api/v1/content", {
      headers: originHeaders(page),
      data: { type: "note", extractedText: `Saved from another device ${Date.now()}, about memory palaces.` },
    });
    const { _id } = await res.json();
    await expect(cardFor(page, _id)).toBeVisible();
  });

  test("files over the size limit are refused before uploading", async ({ page, account }) => {
    void account;
    await page.goto("/library");
    let uploads = 0;
    page.on("request", (r) => r.url().includes("/content/upload") && uploads++);
    const big = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(16 * 1024 * 1024)]);
    await page.locator('input[type="file"]').setInputFiles({ name: "huge.pdf", mimeType: "application/pdf", buffer: big });
    await expect(page.getByText(/over the 15 MB limit/)).toBeVisible();
    expect(uploads).toBe(0);
  });
});

test("deleting can be undone, and otherwise really deletes", async ({ page, account }) => {
  void account;
  const make = async (text: string) =>
    (await (await page.request.post("/api/v1/content", { headers: originHeaders(page), data: { type: "note", extractedText: text } })).json())._id as string;
  const keep = await make(`Keep this note about learning curves ${Date.now()}.`);
  const remove = await make(`Remove this note about forgetting curves ${Date.now()}.`);
  // Let processing finish first: the AI title and tags arriving mid-click shift the layout.
  await waitUntilProcessed(page, keep);
  await waitUntilProcessed(page, remove);

  const deleteFromItemPage = async (id: string) => {
    await page.goto(`/item/${id}`);
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: /delete/i }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
    await expect(page).toHaveURL(/\/library$/);
    await expect(cardFor(page, id)).toHaveCount(0);
  };

  // Undo brings it back.
  await deleteFromItemPage(keep);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(cardFor(page, keep)).toBeVisible();

  // Without undo, it's gone for good once the window closes.
  await deleteFromItemPage(remove);
  await expect
    .poll(async () => (await page.request.get(`/api/v1/content/${remove}`)).status(), { timeout: 15_000 })
    .toBe(404);
  await page.reload();
  await expect(cardFor(page, keep)).toBeVisible();
  await expect(cardFor(page, remove)).toHaveCount(0);
});

test("pages settle instead of refetching in a loop", async ({ page, account }) => {
  void account;
  const res = await page.request.post("/api/v1/content", {
    headers: originHeaders(page),
    data: { type: "note", extractedText: `A note to watch settle ${Date.now()}, about interleaved practice.` },
  });
  const { _id } = await res.json();
  await waitUntilProcessed(page, _id);
  // The worker's account may hold items from earlier tests: wait for all of them.
  await waitUntilAllProcessed(page);

  for (const path of ["/library", `/item/${_id}`]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const calls: string[] = [];
    const count = (r: { url(): string; method(): string }) => {
      if (r.url().includes("/api/v1/") && !r.url().includes("/api/v1/events")) calls.push(`${r.method()} ${new URL(r.url()).pathname}`);
    };
    page.on("request", count);
    await page.waitForTimeout(6000);
    page.off("request", count);
    // Nothing is processing, so an idle page should make (almost) no requests.
    expect(calls.length, `${path} made ${calls.length} API calls while idle: ${calls.join(", ")}`).toBeLessThanOrEqual(2);
  }
});
