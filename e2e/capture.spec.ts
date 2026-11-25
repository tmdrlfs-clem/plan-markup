// Capture (founder 2026-11-24) on the production build, with fixtures/pdf/snap.pdf
// (a rectangle 100–300 × 100–250 pt and two crossing lines 400–600 × 100–300).
// Covers: the rail's Capture; a box over them captures the drawing's own lines
// as markups (one group) and says so; Select is armed and Ctrl+V pastes them
// at the pointer, selected as one group; the pasted capture is added to the
// Tool Chest from its context menu; a box over an empty part of the sheet
// captures it as an image instead.
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./helpers";

const PDF = path.join(__dirname, "..", "fixtures", "pdf", "snap.pdf");
const A4_HEIGHT = 595;

const canvas = (page: Page) => page.getByTestId("drawing-canvas");
const markups = (page: Page) => page.getByTestId("markups-canvas");
const chest = (page: Page) => page.getByRole("complementary", { name: "Tool Chest" });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Add to Tool Chest" });

async function showChest(page: Page) {
  await expect(async () => {
    const radio = page.getByRole("radio", { name: "Tool Chest" });
    if ((await radio.getAttribute("aria-checked")) !== "true") await radio.click();
    await expect(chest(page)).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
}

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

test("Capture: the drawing's own lines become a markup group; Ctrl+V pastes it; Add to Tool Chest; an empty box is an image", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/sign-in");
  await signIn(page, "admin@plan-markup.test");
  await expect(page).toHaveURL("/workspace");
  await showChest(page);
  await open(page);

  await page.getByRole("toolbar", { name: "Drawing tools" }).getByRole("radio", { name: "Capture" }).click();
  await stable(page);
  await drag(page, [90, 90], [610, 310]);
  await expect(page.getByText(/^Captured \d+ items$/)).toBeVisible({ timeout: 15_000 });
  const captured = Number((await page.getByText(/^Captured \d+ items$/).textContent())!.match(/\d+/)![0]);
  expect(captured).toBeGreaterThanOrEqual(3);
  // Nothing was added to the drawing yet; Select is armed.
  expect(await count(page)).toBe(0);
  await expect(page.getByRole("toolbar", { name: "Drawing tools" }).getByRole("radio", { name: "Select", exact: true })).toHaveAttribute("aria-checked", "true");

  // Ctrl+V at the pointer: one group, selected.
  const at = await screenOf(page, 420, 450);
  await page.mouse.move(at.x, at.y);
  await canvas(page).focus();
  await page.keyboard.press("Control+v");
  await expect.poll(() => count(page)).toBe(captured);
  await expect(page.getByTestId("markups-list-row")).toHaveCount(captured);

  // Right-click on the pasted rectangle's left edge (moved by 70, 250): Add to Tool Chest.
  const edge = await screenOf(page, 170, 420);
  await page.mouse.click(edge.x, edge.y, { button: "right" });
  await page.getByRole("menu", { name: "Markup" }).getByRole("menuitem", { name: /Add to Tool Chest/ }).click();
  await dialog(page).getByRole("textbox", { name: "Name", exact: true }).fill("Captured detail");
  await dialog(page).getByRole("button", { name: "Add tool" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(chest(page).getByRole("button", { name: /Captured detail/ })).toBeVisible();

  // An empty part of the sheet: captured as an image, pasted as one image markup.
  await page.keyboard.press("Escape");
  await page.getByRole("toolbar", { name: "Drawing tools" }).getByRole("radio", { name: "Capture" }).click();
  await stable(page);
  await drag(page, [20, 500], [80, 560]);
  await expect(page.getByText("Captured as an image", { exact: true })).toBeVisible({ timeout: 15_000 });
  const before = await count(page);
  const there = await screenOf(page, 750, 450);
  await page.mouse.move(there.x, there.y);
  await canvas(page).focus();
  await page.keyboard.press("Control+v");
  await expect.poll(() => count(page)).toBe(before + 1);
});
