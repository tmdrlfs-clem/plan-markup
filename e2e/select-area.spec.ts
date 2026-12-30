// Select Area (founder 2026-11-25) on the production build, with fixtures/pdf/snap.pdf
// (a rectangle 100–300 × 100–250 pt and two crossing lines 400–600 × 100–300).
// Covers: the rail's Select Area; a box over the rectangle is copied (the toast
// says so) without adding anything; Select is armed and Ctrl+V pastes it as one
// markup; a new blank drawing takes the same paste.
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./helpers";

const PDF = path.join(__dirname, "..", "fixtures", "pdf", "snap.pdf");
const A4_HEIGHT = 595;

const canvas = (page: Page) => page.getByTestId("drawing-canvas");
const markups = (page: Page) => page.getByTestId("markups-canvas");

async function open(page: Page) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("toolbar", { name: "Document" }).getByRole("button", { name: "Open…" }).click();
  await (await chooser).setFiles({ name: "snap.pdf", mimeType: "application/pdf", buffer: readFileSync(PDF) });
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

async function drag(page: Page, from: [number, number], to: [number, number]) {
  const a = await screenOf(page, ...from);
  const b = await screenOf(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
}

const count = async (page: Page) => Number((await markups(page).getAttribute("data-markup-count")) ?? "0");

test("Select Area: a box of the sheet is copied as it is; Ctrl+V pastes it here and on a new blank drawing", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/sign-in");
  await signIn(page, "admin@plan-markup.test");
  await expect(page).toHaveURL("/workspace");
  await open(page);

  const toolbar = page.getByRole("toolbar", { name: "Document" });
  await toolbar.getByRole("radio", { name: "Select Area" }).click();
  await stable(page);
  await drag(page, [90, 90], [310, 260]);
  await expect(page.getByText("Copied", { exact: true })).toBeVisible({ timeout: 20_000 });
  // Nothing was added to the drawing yet; Select is armed.
  expect(await count(page)).toBe(0);
  await expect(toolbar.getByRole("radio", { name: "Select", exact: true })).toHaveAttribute("aria-checked", "true");

  // Ctrl+V at the pointer: one markup, the copied part.
  const at = await screenOf(page, 450, 450);
  await page.mouse.move(at.x, at.y);
  await canvas(page).focus();
  await page.keyboard.press("Control+v");
  await expect.poll(() => count(page)).toBe(1);
  await expect(page.getByTestId("markups-list-row")).toHaveCount(1);
  await expect(page.getByTestId("markups-list-row").first()).toContainText("Select Area");

  // A new blank drawing: Ctrl+V pastes the same part there.
  await page.getByRole("toolbar", { name: "Document" }).getByRole("button", { name: "New…" }).click();
  await page.getByRole("dialog", { name: "New drawing" }).getByRole("button", { name: "Create" }).click();
  await expect(canvas(page)).toHaveAttribute("data-state", "ready");
  await stable(page);
  expect(await count(page)).toBe(0);
  const box = (await canvas(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await canvas(page).focus();
  await page.keyboard.press("Control+v");
  await expect.poll(() => count(page)).toBe(1);
});
