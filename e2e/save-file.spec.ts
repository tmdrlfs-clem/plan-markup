// Save (founder 2026-11-24) on the production build, with fixtures/pdf/snap.pdf.
// Automation has no file picker, so Save downloads the PDF here (Chrome and
// Edge write it over the opened file). Covers: a rectangle drawn; Save writes
// it as an editable annotation after the original's unchanged bytes; opening
// the saved file again is the same drawing (one rectangle, editable, not
// drawn twice); with no markups saved in Plan Markup (another computer and
// account state), the markups come back from the file itself.
import { readFileSync } from "node:fs";
import path from "node:path";
import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { DB_URL } from "./global-setup";
import { signIn } from "./helpers";

const PDF = path.join(__dirname, "..", "fixtures", "pdf", "snap.pdf");
const A4_HEIGHT = 595;

const canvas = (page: Page) => page.getByTestId("drawing-canvas");
const markups = (page: Page) => page.getByTestId("markups-canvas");

async function openBytes(page: Page, buffer: Buffer) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("toolbar", { name: "Document" }).getByRole("button", { name: "Open…" }).click();
  await (await chooser).setFiles({ name: "snap.pdf", mimeType: "application/pdf", buffer });
  await expect(canvas(page)).toHaveAttribute("data-state", "ready");
}

async function screenOf(page: Page, x: number, y: number) {
  const box = (await canvas(page).boundingBox())!;
  const [zoom, cx, cy] = ((await canvas(page).getAttribute("data-view")) ?? "").split(" ").map(Number);
  return { x: box.x + box.width / 2 + (x - cx) * zoom, y: box.y + box.height / 2 + (A4_HEIGHT - y - cy) * zoom };
}

async function stable(page: Page) {
  let last = "";
  await expect
    .poll(async () => {
      const now = `${JSON.stringify(await canvas(page).boundingBox())} ${await canvas(page).getAttribute("data-view")}`;
      const same = now === last;
      last = now;
      return same;
    }, { intervals: [100, 100, 200, 200, 400] })
    .toBe(true);
}

async function press(page: Page, key: string) {
  await expect(async () => {
    await canvas(page).focus();
    await expect(canvas(page)).toBeFocused({ timeout: 200 });
  }).toPass();
  await page.keyboard.press(key);
}

async function signInFresh(page: Page) {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/sign-in");
  await signIn(page, "admin@plan-markup.test");
  await expect(page).toHaveURL("/workspace");
}

test("Save writes the markups into the PDF; the saved PDF opens again as the same drawing, editable", async ({ page, browser }) => {
  const original = readFileSync(PDF);
  await signInFresh(page);
  await openBytes(page, original);

  await press(page, "r");
  await stable(page);
  const a = await screenOf(page, 500, 300);
  const b = await screenOf(page, 650, 400);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
  await expect(markups(page)).toHaveAttribute("data-captions", "Rectangle");

  const download = page.waitForEvent("download");
  await page.getByRole("toolbar", { name: "Document" }).getByRole("button", { name: "Save", exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("snap.pdf");
  await expect(page.getByText("Downloaded snap.pdf", { exact: true })).toBeVisible();
  const saved = readFileSync(await file.path());
  // The original, byte for byte, then the app's update.
  expect(saved.length).toBeGreaterThan(original.length);
  expect(Buffer.compare(saved.subarray(0, original.length), original)).toBe(0);
  const doc = await PDFDocument.load(saved);
  const annots = doc.getPage(0).node.Annots()!;
  const subtypes = Array.from({ length: annots.size() }, (_, i) => annots.lookup(i, PDFDict).lookup(PDFName.of("Subtype"))!.toString());
  expect(subtypes).toEqual(["/Square"]);
  expect(doc.catalog.has(PDFName.of("PlanMarkupSave"))).toBe(true);

  // Closed (saved: no prompt) and opened again: the same drawing, one rectangle.
  await page.getByRole("menubar").getByRole("menuitem", { name: "File" }).click();
  await page.getByRole("menuitem", { name: /Close drawing/ }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await openBytes(page, saved);
  await expect(markups(page)).toHaveAttribute("data-captions", "Rectangle");
  await expect(markups(page)).toHaveAttribute("data-markup-count", "1");

  // Nothing saved in Plan Markup (the account's sets gone, a fresh browser): the file brings the rectangle back.
  const email = `e2e-${test.info().testId}-r${test.info().retry}@plan-markup.test`.toLowerCase();
  const client = new pg.Client({ connectionString: DB_URL });
  await client.connect();
  try {
    await client.query(`delete from public.drawings where owner_id = (select id from auth.users where email = $1)`, [email]);
  } finally {
    await client.end();
  }
  const context = await browser.newContext();
  const other = await context.newPage();
  await signInFresh(other);
  await openBytes(other, saved);
  await expect(markups(other)).toHaveAttribute("data-captions", "Rectangle", { timeout: 15_000 });
  await expect(markups(other)).toHaveAttribute("data-markup-count", "1");
  await context.close();
});
