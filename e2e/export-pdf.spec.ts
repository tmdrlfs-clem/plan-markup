// Stories 8.1 / 8.2: File → Export → Editable PDF, and Flatten, on the committed fixture fixtures/pdf/snap.pdf.
// Covers: a length, a rectangle and a white-out drawn; the ExportDialog (all
// pages, the count it writes); the download is the drawing's own name and
// holds the length (its caption as /Contents) and the rectangle as native
// annotations, the white-out burned into page 1 (no annotation left); a toast
// says it was exported; the markup set is unchanged.
import { readFileSync } from "node:fs";
import path from "node:path";
import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFString } from "@cantoo/pdf-lib";
import { expect, test, type Page } from "@playwright/test";
import { activityEvents, signIn } from "./helpers";

const PDF = path.join(__dirname, "..", "fixtures", "pdf", "snap.pdf");
const A4_HEIGHT = 595;

const canvas = (page: Page) => page.getByTestId("drawing-canvas");
const markups = (page: Page) => page.getByTestId("markups-canvas");

/** Shows the Tool Chest panel (its switcher radio toggles: click only when it is not shown). */
async function open(page: Page) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("toolbar", { name: "Document" }).getByRole("button", { name: "Open…" }).click();
  await (await chooser).setFiles({ name: "snap.pdf", mimeType: "application/pdf", buffer: readFileSync(PDF) });
  await expect(canvas(page)).toHaveAttribute("data-state", "ready");
  await expect(canvas(page)).toHaveAttribute("data-snap-index", /^\d+$/, { timeout: 20_000 });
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

async function drag(page: Page, from: [number, number], to: [number, number]) {
  const a = await screenOf(page, ...from);
  const b = await screenOf(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
}

/** How far from grey the drawing's most coloured point is, 0 to 255 (the drawing itself, not the markups on it). */
const mostColour = (page: Page) =>
  page.getByTestId("tiles-canvas").evaluate((el) => {
    const c = el as HTMLCanvasElement;
    const { data } = c.getContext("2d")!.getImageData(0, 0, c.width, c.height);
    // (The backdrop round the sheet is all but grey.)
    let most = 0;
    for (let i = 0; i < data.length; i += 4) most = Math.max(most, Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]));
    return most;
  });

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png` });
};

const text = (d: PDFDict, key: string) => (d.lookup(PDFName.of(key)) as PDFString | PDFHexString | undefined)?.decodeText();

test("export an editable PDF: native annotations, the caption as shown, white-out burned in", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/sign-in");
  await signIn(page, "admin@plan-markup.test");
  await expect(page).toHaveURL("/workspace");
  await open(page);

  await press(page, "Shift+Alt+L");
  await stable(page);
  for (const [x, y] of [[500, 150], [700, 150]] as const) {
    const at = await screenOf(page, x, y);
    await page.mouse.click(at.x, at.y);
  }
  await press(page, "r");
  await stable(page);
  await drag(page, [500, 300], [650, 400]);
  await press(page, "Shift+W");
  await stable(page);
  await drag(page, [700, 300], [760, 360]);
  // Founder 2026-12-09: the white-out goes straight into the drawing, not a markup.
  await expect(markups(page)).toHaveAttribute("data-captions", /^[^|]+ \| Rectangle$/, { timeout: 20_000 });
  await expect(canvas(page)).toHaveAttribute("data-state", "ready");
  const captions = (await markups(page).getAttribute("data-captions")) ?? "";
  const lengthCaption = captions.split(" | ")[0];

  await page.getByRole("menubar").getByRole("menuitem", { name: "File" }).click();
  await page.getByRole("menuitem", { name: "Export" }).click();
  await page.getByRole("menuitem", { name: "Editable PDF…" }).click();
  const dialog = page.getByRole("dialog", { name: "Export editable PDF" });
  await expect(dialog.getByTestId("export-count")).toHaveText("2 markups will be written.");
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("snap.pdf");
  await expect(page.getByText("Exported snap.pdf", { exact: true })).toBeVisible();
  await expect(dialog).toBeHidden();

  const doc = await PDFDocument.load(readFileSync(await file.path()));
  const annots = doc.getPage(0).node.Annots()!;
  const dicts = Array.from({ length: annots.size() }, (_, i) => annots.lookup(i, PDFDict));
  const subtypes = dicts.map((d) => d.lookup(PDFName.of("Subtype"))!.toString());
  expect(subtypes).toEqual(["/Line", "/Square"]);
  expect(text(dicts[0], "Contents")).toBe(lengthCaption);
  expect(text(dicts[0], "Subj")).toBe("Length");
  expect(text(dicts[1], "T")).not.toBe("");
  // The white-out is drawn into the page, not left as an annotation.
  const xobjects = doc.getPage(0).node.Resources()!.lookup(PDFName.of("XObject"), PDFDict);
  expect(xobjects.keys().some((k) => k.asString().startsWith("/FlatAp"))).toBe(true);
  // The drawing in the app is unchanged.
  await expect(markups(page)).toHaveAttribute("data-captions", captions);
});

// Story 8.2: File → Export → Flattened PDF… writes a new PDF with the markups drawn into the pages.
// 2026-11-21: Flatten… (Ctrl+Shift+M) draws them into the open drawing; Ctrl+Z and Tools → Unflatten take them out.
// 2026-12-30: Remove colour makes the drawing grey, with what was flattened into it; Ctrl+Z brings the colour back first.
test("flatten: a flattened copy downloads; Ctrl+Shift+M flattens in place, Ctrl+Z and Unflatten bring the markups back", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/sign-in");
  await signIn(page, "admin@plan-markup.test");
  await expect(page).toHaveURL("/workspace");
  await open(page);

  await press(page, "r");
  await stable(page);
  await drag(page, [500, 300], [650, 400]);
  await drag(page, [700, 300], [760, 360]);
  await expect(markups(page)).toHaveAttribute("data-captions", "Rectangle | Rectangle");

  // Tools → Flatten… shows the key; Unflatten is next to it (both on the toolbar too).
  await page.getByRole("menubar").getByRole("menuitem", { name: "Tools" }).click();
  await expect(page.getByRole("menuitem", { name: /^Flatten…/ })).toBeEnabled();
  await expect(page.getByRole("menuitem", { name: "Unflatten" })).toBeEnabled();
  for (const name of ["Flatten…", "Unflatten", "Remove colour"]) await expect(page.getByRole("toolbar", { name: "Document" }).getByRole("button", { name, exact: true })).toBeEnabled();
  await page.keyboard.press("Escape");

  await page.getByRole("menubar").getByRole("menuitem", { name: "File" }).click();
  await page.getByRole("menuitem", { name: "Export" }).click();
  await page.getByRole("menuitem", { name: "Flattened PDF…" }).click();
  const dialog = page.getByRole("dialog", { name: "Flatten and export" });
  await expect(dialog.getByTestId("export-count")).toHaveText("2 markups will be written.");
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Flatten", exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("snap (flattened).pdf");
  await expect(page.getByText("Exported snap (flattened).pdf", { exact: true })).toBeVisible();

  const doc = await PDFDocument.load(readFileSync(await file.path()));
  expect(doc.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
  const xobjects = doc.getPage(0).node.Resources()!.lookup(PDFName.of("XObject"), PDFDict);
  expect(xobjects.keys().filter((k) => k.asString().startsWith("/FlatAp"))).toHaveLength(2);
  // Story 8.4: recorded with the user's markup set, the kind and the counts (never the file name).
  await expect.poll(activityEvents).toEqual([{ name: "markup.exported", kind: "flattened", page_count: 2, markup_count: 2, has_set: true }]);
  // The markups here stay editable, as they were.
  await expect(markups(page)).toHaveAttribute("data-captions", "Rectangle | Rectangle");

  // Flatten in place: asked first; the tab shows the flattened drawing, no markups left to edit.
  await press(page, "Control+Shift+M");
  const ask = page.getByRole("dialog", { name: "Flatten markups into the drawing?" });
  await expect(ask).toContainText("2 markups become part of the drawing");
  await ask.getByRole("button", { name: "Flatten", exact: true }).click();
  const tabs = page.getByRole("tablist", { name: "Open drawings" });
  await expect(tabs.getByRole("tab", { name: "snap (flattened).pdf" })).toBeVisible();
  await expect(canvas(page)).toHaveAttribute("data-state", "ready");
  await expect(markups(page)).not.toHaveAttribute("data-captions", /Rectangle/);

  // Ctrl+Z unflattens: the drawing as it was, the markups editable again.
  await press(page, "Control+z");
  await expect(tabs.getByRole("tab", { name: "snap.pdf" })).toBeVisible();
  await expect(markups(page)).toHaveAttribute("data-captions", "Rectangle | Rectangle");

  // So does Tools → Unflatten, after flattening again.
  await press(page, "Control+Shift+M");
  await page.getByRole("dialog", { name: "Flatten markups into the drawing?" }).getByRole("button", { name: "Flatten", exact: true }).click();
  await expect(tabs.getByRole("tab", { name: "snap (flattened).pdf" })).toBeVisible();
  await expect(canvas(page)).toHaveAttribute("data-state", "ready");

  // Remove colour: the red flattened rectangles go grey too. Ctrl+Z brings the colour back, and only then unflattens.
  await expect.poll(() => mostColour(page)).toBeGreaterThan(100);
  const colour = page.getByRole("toolbar", { name: "Document" }).getByRole("button", { name: "Remove colour" });
  await colour.click();
  await expect(page.getByText("Colour removed", { exact: true })).toBeVisible();
  await expect.poll(() => mostColour(page)).toBeLessThan(8);
  await shot(page, "remove-colour");
  await press(page, "Control+z");
  await expect(page.getByText("The colour is back", { exact: true })).toBeVisible();
  await expect.poll(() => mostColour(page)).toBeGreaterThan(100);
  await expect(tabs.getByRole("tab", { name: "snap (flattened).pdf" })).toBeVisible();
  // The button again does as well, and Unflatten works on a grey drawing: the markups in their colours, the drawing grey.
  await colour.click();
  await expect.poll(() => mostColour(page)).toBeLessThan(8);

  await page.getByRole("menubar").getByRole("menuitem", { name: "Tools" }).click();
  await page.getByRole("menuitem", { name: "Unflatten" }).click();
  await expect(tabs.getByRole("tab", { name: "snap.pdf" })).toBeVisible();
  await expect(markups(page)).toHaveAttribute("data-captions", "Rectangle | Rectangle");
  await page.getByRole("menubar").getByRole("menuitem", { name: "Tools" }).click();
  await page.getByRole("menuitem", { name: "Bring colour back" }).click();
  await expect(page.getByText("The colour is back", { exact: true }).last()).toBeVisible();
  await expect(markups(page)).toHaveAttribute("data-captions", "Rectangle | Rectangle");
});
