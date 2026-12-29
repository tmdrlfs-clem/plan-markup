// Page editing (Story 12.1 / 12.3, founder 2026-12-05) on the committed
// multi-page fixture (fixtures/pdf/multi-page.pdf, four pages): a rectangle on
// page 3; Ctrl+click picks pages 1 and 2 in Thumbnails, the right-click menu
// deletes them (the rectangle follows its page, now page 1); Ctrl+Z puts the
// pages back; Document → Insert pages adds a blank page at the end; Extract
// opens page 1 in a new tab; Split and Combine open new tabs.
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./helpers";

const PDF = path.join(__dirname, "..", "fixtures", "pdf", "multi-page.pdf");

const canvas = (page: Page) => page.getByTestId("drawing-canvas");
const markups = (page: Page) => page.getByTestId("markups-canvas");
const panel = (page: Page) => page.getByRole("complementary", { name: "Thumbnails" });
const options = (page: Page) => panel(page).getByRole("listbox", { name: "Page thumbnails" }).getByRole("option");
const rows = (page: Page) => page.getByTestId("markups-list-row");
const dialog = (page: Page) => page.getByRole("dialog");
const tabs = (page: Page) => page.getByRole("tablist", { name: /drawings/i }).getByRole("tab");

async function focusCanvas(page: Page) {
  await expect(async () => {
    await canvas(page).focus();
    await expect(canvas(page)).toBeFocused({ timeout: 200 });
  }).toPass();
}

async function documentMenu(page: Page, item: string) {
  await page.getByRole("menubar", { name: "Main menu" }).getByRole("menuitem", { name: "Document" }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

test("page editing: delete picked pages (markups follow), undo, insert a blank page, extract, split, combine", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  const page = await context.newPage();
  await page.goto("/sign-in");
  await signIn(page, "admin@plan-markup.test");
  await expect(page).toHaveURL("/workspace");

  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("toolbar", { name: "Document" }).getByRole("button", { name: "Open…" }).click();
  await (await chooser).setFiles({ name: "multi-page.pdf", mimeType: "application/pdf", buffer: readFileSync(PDF) });
  await expect(canvas(page)).toHaveAttribute("data-state", "ready");
  await page.keyboard.press("Alt+KeyT");
  await expect(options(page)).toHaveCount(4);

  // A rectangle on page 3.
  await options(page).nth(2).click();
  await expect(options(page).nth(2)).toHaveAttribute("aria-current", "page");
  await focusCanvas(page);
  await page.keyboard.press("r");
  await expect(page.getByText(/^Rectangle: drag from corner to corner/)).toBeVisible();
  const box = (await canvas(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2 - 40);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 40, { steps: 5 });
  await page.mouse.up();
  await expect(markups(page)).toHaveAttribute("data-captions", "Rectangle");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Alt+l");
  await expect(rows(page)).toHaveCount(1);
  // The list names the page by its sheet number: page 3 is FP-202.
  await expect(rows(page).first()).toContainText("FP-202");

  // Ctrl+click picks page 1 and page 2 (the current page, 3, is not kept: the first Ctrl+click picks it too, so unpick it).
  await options(page).nth(0).click({ modifiers: ["Control"] });
  await options(page).nth(1).click({ modifiers: ["Control"] });
  await options(page).nth(2).click({ modifiers: ["Control"] });
  await expect(options(page).nth(0)).toHaveAttribute("data-picked", "true");
  await expect(options(page).nth(1)).toHaveAttribute("data-picked", "true");
  await expect(options(page).nth(2)).not.toHaveAttribute("data-picked", "true");
  await options(page).nth(1).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete 2 pages…" }).click();
  await expect(dialog(page).getByRole("textbox", { name: "Pages" })).toHaveValue("1-2");
  await dialog(page).getByRole("button", { name: "Delete 2 pages" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(options(page)).toHaveCount(2);
  // The rectangle went with its page (FP-202), now page 1.
  await expect(options(page).nth(0)).toHaveAttribute("aria-label", "Page 1, FP-202", { timeout: 15_000 });
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("FP-202");
  await options(page).nth(0).click();
  await expect(markups(page)).toHaveAttribute("data-captions", "Rectangle");
  await options(page).nth(1).click();
  await expect(markups(page)).not.toHaveAttribute("data-captions", "Rectangle");

  // Ctrl+Z with no step left puts the pages back, the rectangle on page 3 again.
  await focusCanvas(page);
  await page.keyboard.press("Control+z");
  await expect(options(page)).toHaveCount(4);
  await expect(rows(page)).toHaveCount(1);
  await options(page).nth(2).click();
  await expect(markups(page)).toHaveAttribute("data-captions", "Rectangle");

  // Document → Insert pages: one blank page after page 4.
  await options(page).nth(3).click();
  await documentMenu(page, "Insert pages…");
  await dialog(page).getByRole("combobox", { name: "Insert" }).click();
  await page.getByRole("option", { name: "Blank pages" }).click();
  await dialog(page).getByRole("button", { name: "Insert" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(options(page)).toHaveCount(5);

  // Extract page 3 (with its rectangle) into a new tab.
  await options(page).nth(2).click();
  await documentMenu(page, "Extract pages…");
  await expect(dialog(page).getByRole("textbox", { name: "Pages" })).toHaveValue("3");
  await dialog(page).getByRole("button", { name: "Extract 1 page" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(tabs(page)).toHaveCount(2);
  await expect(canvas(page)).toHaveAttribute("data-state", "ready");
  await expect(options(page)).toHaveCount(1);
  await expect(markups(page)).toHaveAttribute("data-captions", "Rectangle");

  // Combine the two open drawings into a third tab: 5 + 1 pages.
  await documentMenu(page, "Combine drawings…");
  await expect(page.getByTestId("combine-list").getByRole("listitem")).toHaveCount(2);
  await dialog(page).getByRole("button", { name: "Combine 2" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(tabs(page)).toHaveCount(3);
  await expect(tabs(page).nth(2)).toHaveAttribute("aria-selected", "true");
  // Thumbnails draws only the rows near the view: count the pages from the status bar.
  await expect(page.getByTestId("status-announcement")).toContainText(/Page \d+ of 6/);

  // Split the combined drawing every 3 pages: two more tabs.
  await documentMenu(page, "Split drawing…");
  await dialog(page).getByRole("spinbutton", { name: "Pages per part" }).fill("3");
  // A number field takes its value on leaving it.
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("split-summary")).toContainText("2 parts");
  await dialog(page).getByRole("button", { name: "Split" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(tabs(page)).toHaveCount(5);
  await context.close();
});
