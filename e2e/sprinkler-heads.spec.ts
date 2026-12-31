// Founder 2026-12-22: the designer lays heads out by hand in the Sprinkler panel.
//   snap.pdf (Story 4.1): page 1 A4 landscape, a rectangle (100, 100)-(300, 250).
// Covers: with no zone on the page, Head places heads for the chosen hazard class; the panel shows
// that class's figures and coverage; no auto placement; undo; a room outlined round heads already
// there checks them; the heads are there after a reload. Pipe: heads come up along the line as it
// stretches; the pipe moves, copies, stretches and is deleted with its heads. Connect: the pipe
// joins the heads beside it by flexis or branches; To walls: distances to the walls; both exported.
// Dimensions: all, by kind, one by one (Choose) or the selected heads' only; exported as shown.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { PDFDict, PDFDocument, PDFName, type PDFHexString, type PDFString } from "@cantoo/pdf-lib";
import { openWay, signIn } from "./helpers";

const PDF = path.join(__dirname, "..", "fixtures", "pdf", "snap.pdf");
const A4_HEIGHT = 595;

const canvas = (page: Page) => page.getByTestId("drawing-canvas");
const panel = (page: Page) => page.getByTestId("sprinkler-panel");
const SHOTS = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};

async function screenOf(page: Page, x: number, y: number) {
  const box = (await canvas(page).boundingBox())!;
  const [zoom, cx, cy] = ((await canvas(page).getAttribute("data-view")) ?? "").split(" ").map(Number);
  return { x: box.x + box.width / 2 + (x - cx) * zoom, y: box.y + box.height / 2 + (A4_HEIGHT - y - cy) * zoom };
}
async function clickAt(page: Page, x: number, y: number) {
  const at = await screenOf(page, x, y);
  await page.mouse.move(at.x, at.y);
  await page.mouse.click(at.x, at.y);
}

async function open(page: Page) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("toolbar", { name: "Document" }).getByRole("button", { name: "Open…" }).click();
  await (await chooser).setFiles({ name: "snap.pdf", mimeType: "application/pdf", buffer: readFileSync(PDF) });
  await expect(canvas(page)).toHaveAttribute("data-state", "ready");
}

/** snap.pdf open at 1:100 with the Sprinkler panel shown. */
async function openCalibrated(page: Page) {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/sign-in");
  await signIn(page, "admin@plan-markup.test");
  await expect(page).toHaveURL("/workspace");
  await open(page);
  await canvas(page).focus();
  await page.keyboard.press("Alt+4");
  await page.getByTestId("sprinkler-calibrate-first").getByRole("button", { name: "Calibrate" }).click();
  const dialog = page.getByRole("dialog", { name: "Calibrate" });
  await dialog.getByRole("tab", { name: "By ratio" }).click();
  await dialog.getByTestId("calibrate-ratio").fill("1:100");
  await dialog.getByRole("button", { name: "Apply" }).click();
  await expect(dialog).toBeHidden();
}

/** Picks the class of the heads to come (ELH until one is chosen). */
async function chooseClass(page: Page, hazard: string) {
  await panel(page).getByRole("combobox", { name: "Hazard class" }).click();
  await page.getByRole("option", { name: hazard }).click();
}

// Founder 2026-12-30: the Sprinkler button lists the four ways to design first.
test("Ways: the four are listed first; one chosen shows its own tools, one in hand; the button lists them again", async ({ page }) => {
  await openCalibrated(page);
  const ways = panel(page).getByTestId("sprinkler-ways");
  await expect(ways.getByRole("button")).toHaveCount(4);
  // All four at once, no scrolling.
  for (const n of [1, 4]) await expect(ways.getByRole("button", { name: new RegExp(`^${n}\\. `) })).toBeInViewport({ ratio: 1 });
  await expect(panel(page).getByRole("button", { name: "Head", exact: true })).toHaveCount(0);
  await shot(page, "ways-1-list");

  await ways.getByRole("button", { name: /^1\. Heads/ }).click();
  await expect(panel(page).getByRole("button", { name: "Head", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(panel(page).getByRole("button", { name: "Pipe", exact: true })).toHaveCount(0);
  await expect(panel(page).getByRole("button", { name: "Measure", exact: true })).toHaveAttribute("aria-pressed", "true");
  await shot(page, "ways-2-heads");

  // The toolbar's button goes back to the four, also with the panel open.
  await page.getByRole("toolbar", { name: "Drawing tools" }).getByRole("radio", { name: "Sprinkler tools" }).click();
  await expect(ways.getByRole("button", { name: /^1\. Heads/ })).toHaveAttribute("aria-current", "true");

  // 3: heads right on the pipe; 2: a pipe that takes its heads one by one; 4: all of them as it is drawn.
  const drawn = page.getByTestId("markups-list-row");
  await openWay(page, 3);
  await clickAt(page, 350, 520);
  await clickAt(page, 700, 520);
  await expect(drawn.filter({ hasText: "Sprinkler head" })).toHaveCount(3);
  await shot(page, "ways-3-exposed");

  await openWay(page, 2);
  await expect(page.getByText(/^Pipe: click its start, then its end\. Then choose Head/)).toBeVisible();
  await clickAt(page, 350, 420);
  await clickAt(page, 700, 420);
  await panel(page).getByRole("button", { name: "Head", exact: true }).click();
  await clickAt(page, 400, 390);
  await clickAt(page, 530, 390);
  const third = await screenOf(page, 660, 390);
  await page.mouse.move(third.x, third.y);
  await shot(page, "ways-4-flexi-third-coming");
  await page.keyboard.press("Escape");

  await openWay(page, 1);
  for (const [x, y] of [[380, 300], [440, 240], [500, 300], [560, 240]] as const) await clickAt(page, x, y);
  await openWay(page, 4);
  await expect(panel(page).getByRole("button", { name: "Pipe", exact: true })).toHaveAttribute("aria-pressed", "true");
  await clickAt(page, 350, 270);
  const end = await screenOf(page, 590, 270);
  await page.mouse.move(end.x - 5, end.y);
  await page.mouse.move(end.x, end.y);
  await shot(page, "ways-5-auto-stretching");
  await clickAt(page, 590, 270);
  await page.keyboard.press("Escape");
  await shot(page, "ways-6-all");
});

test("Head: heads by hand with no zone, by hazard class; a room outlined later checks them", async ({ page }) => {
  await openCalibrated(page);
  await openWay(page, 1);
  await expect(panel(page).getByTestId("place-heads")).toHaveCount(0);
  // Founder 2026-12-30: ELH until another class is chosen.
  await expect(panel(page).getByTestId("head-figures")).toContainText("Circle 2.3 m radius");
  await chooseClass(page, "OH");
  await expect(panel(page).getByTestId("head-figures")).toContainText("Circle 2 m radius");
  await chooseClass(page, "ELH");
  await expect(panel(page).getByTestId("head-figures")).toContainText("Circle 2.3 m radius");

  // Two heads in the rectangle, one outside it.
  await panel(page).getByRole("button", { name: "Head", exact: true }).click();
  await clickAt(page, 150, 175);
  await clickAt(page, 250, 175);
  await clickAt(page, 500, 400);
  const over = await screenOf(page, 620, 250);
  await page.mouse.move(over.x, over.y);
  await expect(page.getByText(/^Head: click where each head goes/)).toBeVisible();
  await shot(page, "1-heads-and-ghost");
  await page.keyboard.press("Escape");
  const heads = page.getByTestId("markups-list-row").filter({ hasText: "Sprinkler head" });
  await expect(heads).toHaveCount(3);
  await canvas(page).focus();
  await page.keyboard.press("Control+z");
  await expect(heads).toHaveCount(2);
  await page.keyboard.press("Control+y");
  await expect(heads).toHaveCount(3);

  // A room outlined round two of them checks those two.
  await panel(page).getByRole("button", { name: "Polygon room" }).click();
  for (const [x, y] of [
    [100, 100],
    [300, 100],
    [300, 250],
    [100, 250],
  ] as const)
    await clickAt(page, x, y);
  await page.keyboard.press("Enter");
  await expect(panel(page).getByTestId("zone-row")).toHaveCount(1);
  await expect(panel(page).getByTestId("zone-check")).toBeVisible();
  await shot(page, "2-room-check");

  // Saved with the drawing: there again after a reload, the free head too.
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await open(page);
  await expect(heads).toHaveCount(3);
  await openWay(page, 1);
  await expect(panel(page).getByTestId("zone-check")).toBeVisible();
  await expect(panel(page).getByRole("combobox", { name: "Hazard class" })).toHaveText("ELH");
  await shot(page, "3-after-reload");
});

test("Rectangle room: a room by two opposite corners measures its heads to its walls", async ({ page }) => {
  await openCalibrated(page);
  await openWay(page, 1);
  await chooseClass(page, "OH");
  await panel(page).getByRole("button", { name: "Head", exact: true }).click();
  await clickAt(page, 150, 175);
  await page.keyboard.press("Escape");
  const dimensions = panel(page).getByRole("button", { name: "Measure", exact: true });
  await expect(dimensions).toHaveAttribute("aria-pressed", "true");

  const rectangle = panel(page).getByRole("button", { name: "Rectangle room" });
  await rectangle.click();
  await expect(page.getByText(/^Room: click one corner, then the opposite one/)).toBeVisible();
  await clickAt(page, 100, 100);
  await clickAt(page, 300, 250);
  const rooms = panel(page).getByTestId("zone-row");
  await expect(rooms).toHaveCount(1);
  // The class of the head in it, not a use guessed for the room.
  await expect(rooms.getByTestId("hazard-chip")).toHaveText("OH");
  await expect(dimensions).toHaveAttribute("aria-pressed", "true");
  await expect(panel(page).getByTestId("walls-guess")).toHaveCount(0);
  await shot(page, "room-by-two-corners");

  // It stays armed for the next room; undone one by one.
  await expect(rectangle).toHaveAttribute("aria-pressed", "true");
  await clickAt(page, 320, 100);
  await clickAt(page, 420, 250);
  await expect(rooms).toHaveCount(2);
  await page.keyboard.press("Control+z");
  await expect(rooms).toHaveCount(1);
});

// Founder 2026-12-30: OH is one class; Custom takes the spacing the designer types in, from 3 m × 3 m.
test("Custom: the spacing typed in lays the heads out and stays with them; OH is one class", async ({ page }) => {
  await openCalibrated(page);
  await openWay(page, 3);
  const spacing = panel(page).getByTestId("custom-figures");
  const field = (name: string) => spacing.getByRole("spinbutton", { name, exact: true });
  await panel(page).getByRole("combobox", { name: "Hazard class" }).click();
  await expect(page.getByRole("option")).toHaveText(["ELH", "OH", "Custom"]);
  await page.getByRole("option", { name: "Custom" }).click();
  await expect(field("Max spacing")).toHaveValue("3");
  await expect(field("Max to wall")).toHaveValue("1.5");
  await expect(field("Max area")).toHaveValue("9");
  await expect(panel(page).getByTestId("head-figures")).toContainText("Circle 1.5 m radius");
  await shot(page, "custom-1-start");
  // 12.3 m of pipe: heads at 0, 3, 6, 9 and 12 m.
  const heads = page.getByTestId("markups-list-row").filter({ hasText: "Sprinkler head" });
  await panel(page).getByRole("button", { name: "Pipe", exact: true }).click();
  await clickAt(page, 350, 480);
  await clickAt(page, 700, 480);
  await expect(heads).toHaveCount(5);
  // 3.5 m: the wall distance and the area follow.
  await field("Max spacing").fill("3.5");
  await field("Max spacing").press("Enter");
  await expect(field("Max to wall")).toHaveValue("1.75");
  await expect(field("Max area")).toHaveValue("12.25");
  await panel(page).getByRole("button", { name: "Pipe", exact: true }).click();
  await clickAt(page, 350, 330);
  await clickAt(page, 700, 330);
  await expect(heads).toHaveCount(9);
  await page.keyboard.press("Escape");
  await shot(page, "custom-2-heads");

  // A max spacing under the min is not taken, and the field says why.
  await field("Max spacing").fill("1.5");
  await field("Max spacing").press("Enter");
  await expect(spacing.getByText("1.5 m is not above the min spacing, 1.8 m")).toBeVisible();
  await expect(field("Max spacing")).toHaveValue("3.5");
  await shot(page, "custom-4-refused");
  await field("Max spacing").selectText();
  await page.keyboard.type("3.5");
  await page.keyboard.press("Enter");
  await expect(spacing.getByText(/is not above/)).toBeHidden();

  // A head placed at 3 m keeps its 3 m, also after a reload.
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await open(page);
  await expect(heads).toHaveCount(9);
  await openWay(page, 3);
  // Esc ends the tool in hand with the mouse over the drawing.
  const over = await screenOf(page, 350, 420);
  await page.mouse.move(over.x, over.y);
  await page.keyboard.press("Escape");
  await clickAt(page, 350, 480);
  await shot(page, "custom-3-picked");
  await expect(field("Max spacing")).toHaveValue("3");
  await clickAt(page, 350, 330);
  await expect(field("Max spacing")).toHaveValue("3.5");
});

test("a drawing kept with the former OH1 and OH3 opens with its heads as OH, their circles the same", async ({ page }) => {
  await openCalibrated(page);
  await openWay(page, 1);
  await chooseClass(page, "OH");
  await panel(page).getByRole("button", { name: "Head", exact: true }).click();
  await clickAt(page, 350, 480);
  await clickAt(page, 500, 480);
  await clickAt(page, 350, 330);
  const heads = page.getByTestId("markups-list-row").filter({ hasText: "Sprinkler head" });
  await expect(heads).toHaveCount(3);
  await shot(page, "former-1-before");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("toolbar", { name: "Document" })).toBeVisible();
  // As the app kept them before OH became one class: a head of OH1, the others of OH3.
  const changed = await page.evaluate(() => {
    let n = 0;
    for (const key of Object.keys(sessionStorage).filter((k) => k.startsWith("pm.editor.v1.")))
      sessionStorage.setItem(key, sessionStorage.getItem(key)!.replace(/"hazard":"OH"/g, () => `"hazard":"${n++ ? "OH3" : "OH1"}"`));
    return n;
  });
  expect(changed).toBeGreaterThanOrEqual(3);
  await open(page);
  await expect(heads).toHaveCount(3);
  await openWay(page, 1);
  await chooseClass(page, "ELH"); // for the heads to come: the ones there keep theirs
  const over = await screenOf(page, 350, 420);
  await page.mouse.move(over.x, over.y);
  await page.keyboard.press("Escape");
  for (const [x, y] of [[350, 480], [500, 480], [350, 330]]) {
    await clickAt(page, x, y);
    await expect(panel(page).getByRole("combobox", { name: "Hazard class" })).toHaveText("OH");
    await expect(panel(page).getByTestId("head-figures")).toContainText("Circle 2 m radius · max spacing 4 m");
  }
  await shot(page, "former-2-after");
});

// Founder 2026-12-30: heads dragged round and right-clicked line up with the first of them.
test("Line up: a right-click on the selected heads puts them level with the leftmost, or under the topmost", async ({ page }) => {
  await openCalibrated(page);
  await openWay(page, 1);
  for (const [x, y] of [[380, 400], [505, 404], [640, 396], [386, 300], [376, 200]] as const) await clickAt(page, x, y);
  await page.keyboard.press("Escape");
  await page.keyboard.press("v");
  const round = async (x0: number, y0: number, x1: number, y1: number) => {
    const [from, to] = [await screenOf(page, x0, y0), await screenOf(page, x1, y1)];
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2);
    await page.mouse.move(to.x, to.y);
    await page.mouse.up();
  };
  const menuAt = async (x: number, y: number) => {
    const at = await screenOf(page, x, y);
    await page.mouse.click(at.x, at.y, { button: "right" });
    return page.getByRole("menu", { name: "Markup" });
  };

  await round(340, 430, 680, 370);
  await shot(page, "line-up-1-before");
  let menu = await menuAt(505, 404);
  await expect(menu.getByRole("menuitem").first()).toHaveText("Line up horizontally");
  await expect(menu.getByRole("menuitem").nth(1)).toHaveText("Line up vertically");
  await shot(page, "line-up-2-menu");
  await menu.getByRole("menuitem", { name: "Line up horizontally" }).click();
  await expect(menu).toBeHidden();
  await shot(page, "line-up-3-row");
  await expect(page.getByRole("button", { name: "Undo Line up heads" })).toBeEnabled();

  // Down the left: under the topmost.
  await round(340, 430, 430, 170);
  menu = await menuAt(380, 400);
  await expect(menu.getByRole("menuitem", { name: "Line up horizontally" })).toBeDisabled();
  await menu.getByRole("menuitem", { name: "Line up vertically" }).click();
  await expect(menu).toBeHidden();
  await shot(page, "line-up-4-column");

  // One head: nothing to line up.
  await clickAt(page, 640, 400);
  menu = await menuAt(640, 400);
  await expect(menu.getByRole("menuitem").first()).toContainText("Cut");
});

test("Pipe: heads come up along the line at the spacing, and go with it", async ({ page }) => {
  await openCalibrated(page);
  // The list draws only the rows in view, so what is there is counted in all.
  const counts = (n: number) => expect(page.getByText(`${n} markups`, { exact: true })).toBeVisible();
  const has = (pipes: number, heads: number) => counts(pipes + heads);
  const hover = async (x: number, y: number) => {
    const at = await screenOf(page, x, y);
    await page.mouse.move(at.x - 5, at.y);
    await page.mouse.move(at.x, at.y);
  };
  const drag = async (from: [number, number], to: [number, number]) => {
    await hover(...from);
    await page.mouse.down();
    const at = await screenOf(page, ...to);
    await page.mouse.move(at.x - 20, at.y, { steps: 4 });
    await page.mouse.move(at.x, at.y);
  };

  // OH: heads 4 m apart (113.4 pt at 1:100), so four on 14.1 m.
  await openWay(page, 3);
  await chooseClass(page, "OH");
  await expect(panel(page).getByTestId("pipe-figures")).toHaveText("Next pipe: at most 3 m away");
  await panel(page).getByRole("button", { name: "Pipe", exact: true }).click();
  await expect(page.getByText(/^Pipe: click its start, then its end/)).toBeVisible();
  await clickAt(page, 350, 500);
  await hover(750, 500);
  await shot(page, "4-pipe-stretching");
  await clickAt(page, 750, 500);
  await has(1, 4);

  // One undo step for the pipe and its heads.
  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("markups-list-row")).toHaveCount(0);
  await page.keyboard.press("Control+y");
  await has(1, 4);

  // The next one farther away than 3 m, as it is drawn.
  await clickAt(page, 350, 390);
  await hover(700, 390);
  await shot(page, "5-second-pipe-too-far");
  await clickAt(page, 700, 390);
  await has(2, 8);

  // Its end pulled in, then out: heads go and come up.
  await page.keyboard.press("Escape");
  await clickAt(page, 380, 390);
  await drag([700, 390], [600, 390]);
  await shot(page, "6-end-pulled-in");
  await page.mouse.up();
  await has(2, 7);
  await drag([600, 390], [815, 390]);
  await shot(page, "7-end-pulled-out");
  await page.mouse.up();
  await has(2, 9);

  // Moved: the heads go along, and the distance to the next pipe is right again.
  await drag([400, 390], [400, 416]);
  await page.mouse.up();
  await has(2, 9);
  await clickAt(page, 600, 330);
  await shot(page, "8-moved-within-3m");

  // Copied with Ctrl + drag, and the copy deleted.
  await clickAt(page, 400, 416);
  await page.keyboard.down("Control");
  await drag([400, 416], [400, 335]);
  await page.mouse.up();
  await page.keyboard.up("Control");
  await has(3, 14);
  await shot(page, "9-copied-row");
  await clickAt(page, 400, 335);
  await page.keyboard.press("Delete");
  await has(2, 9);

  // The Line tool draws plain lines again.
  await page.keyboard.press("l");
  await clickAt(page, 350, 300);
  await clickAt(page, 700, 300);
  await counts(12);
  await page.keyboard.press("Escape");

  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await open(page);
  await counts(12);
});

test("Pipe connects heads by flexi or branch; To walls measures them; both are in the exported PDF", async ({ page }) => {
  await openCalibrated(page);
  await openWay(page, 4);
  await chooseClass(page, "OH");
  const counts = (n: number) => expect(page.getByText(`${n} markups`, { exact: true })).toBeVisible();
  const hover = async (x: number, y: number) => {
    const at = await screenOf(page, x, y);
    await page.mouse.move(at.x - 5, at.y);
    await page.mouse.move(at.x, at.y);
  };
  const drag = async (from: [number, number], to: [number, number]) => {
    await hover(...from);
    await page.mouse.down();
    const at = await screenOf(page, ...to);
    await page.mouse.move(at.x - 12, at.y, { steps: 4 });
    await page.mouse.move(at.x, at.y);
  };

  // Heads either side of where the pipe goes, 1.06 m (30 pt) off it, in the rectangle (100, 100)-(300, 250).
  await panel(page).getByRole("button", { name: "Head", exact: true }).click();
  for (const [x, y] of [
    [140, 205],
    [200, 145],
    [260, 205],
  ] as const)
    await clickAt(page, x, y);
  await expect(panel(page).getByRole("combobox", { name: "Connect by" })).toHaveText("Flexi (curved)");
  await expect(panel(page).getByTestId("connect-settings")).toBeVisible();
  await panel(page).getByRole("button", { name: "Pipe", exact: true }).click();
  await expect(page.getByText(/^Pipe: click its start, then its end; the heads near it are connected/)).toBeVisible();
  await clickAt(page, 120, 175);
  await hover(285, 175);
  await shot(page, "10-flexi-stretching");
  await clickAt(page, 285, 175);
  await counts(4);
  await page.keyboard.press("Escape");
  await shot(page, "11-flexi");

  // The pipe chosen, it joins them by branches instead.
  await clickAt(page, 170, 175);
  await panel(page).getByRole("combobox", { name: "Connect by" }).click();
  await page.getByRole("option", { name: "Branch (straight)" }).click();
  await clickAt(page, 500, 400);
  await shot(page, "12-branch");

  // To the walls: the left head's distance put onto another line and back, then the head moved.
  await panel(page).getByRole("button", { name: "To walls", exact: true }).click();
  // Each end head to its side wall, the two rows to the walls behind them (a row's once).
  await counts(8);
  await shot(page, "13-to-walls");
  await drag([115, 205], [140, 215]);
  await page.mouse.up();
  await canvas(page).focus();
  await page.keyboard.press("Control+z");
  await drag([140, 205], [150, 200]);
  await shot(page, "14-head-dragged-with-walls");
  await page.mouse.up();
  await shot(page, "15-head-moved");

  // Exported: the branches and the distances are there, though only the distances to walls are markups.
  await page.getByRole("menubar").getByRole("menuitem", { name: "File" }).click();
  await page.getByRole("menuitem", { name: "Export" }).click();
  await page.getByRole("menuitem", { name: "Editable PDF…" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("dialog", { name: "Export editable PDF" }).getByRole("button", { name: "Export" }).click();
  const bytes = readFileSync(await (await download).path());
  if (SHOTS) writeFileSync(path.join(SHOTS, "exported.pdf"), bytes);
  const annots = (await PDFDocument.load(bytes)).getPage(0).node.Annots()!;
  const subjects = Array.from({ length: annots.size() }, (_, i) => (annots.lookup(i, PDFDict).lookup(PDFName.of("Subj")) as PDFString | PDFHexString).decodeText());
  expect(subjects.filter((t) => t === "Branch pipe")).toHaveLength(3);
  expect(subjects.filter((t) => t === "Sprinkler pipe")).toHaveLength(1);
  expect(subjects.filter((t) => t === "Wall distance").length).toBeGreaterThan(1);
  expect(subjects.length).toBeGreaterThan(10);

  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await open(page);
  await openWay(page, 4);
  await page.keyboard.press("Escape");
  await clickAt(page, 170, 175);
  await expect(panel(page).getByRole("combobox", { name: "Connect by" })).toHaveText("Branch (straight)");
});

// Founder 2026-12-23: all the dimensions at once are too many to read.
test("Dimensions are switched on and off by kind, one by one and for the selected heads, and exported as shown", async ({ page }) => {
  await openCalibrated(page);
  await openWay(page, 1);
  await chooseClass(page, "OH");
  const controls = panel(page).getByTestId("dimension-controls");
  /** The texts of the dimensions in the exported PDF (whole millimetres), smallest first. */
  const exported = async () => {
    await page.getByRole("menubar").getByRole("menuitem", { name: "File" }).click();
    await page.getByRole("menuitem", { name: "Export" }).click();
    await page.getByRole("menuitem", { name: "Editable PDF…" }).click();
    const dialog = page.getByRole("dialog", { name: "Export editable PDF" });
    const download = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Export" }).click();
    const bytes = readFileSync(await (await download).path());
    await expect(dialog).toBeHidden();
    const annots = (await PDFDocument.load(bytes)).getPage(0).node.Annots();
    const all = annots ? Array.from({ length: annots.size() }, (_, i) => annots.lookup(i, PDFDict)) : [];
    return all.filter((a) => String(a.get(PDFName.of("IT"))) === "/LineDimension").map((a) => Number((a.lookup(PDFName.of("Contents")) as PDFString | PDFHexString).decodeText())).sort((a, b) => a - b);
  };

  // A row of three, 60 pt (2117 mm) and 85 pt (2999 mm) apart, away from the rectangle.
  await panel(page).getByRole("button", { name: "Head", exact: true }).click();
  for (const x of [450, 510, 595]) await clickAt(page, x, 400);
  await expect(controls.getByTestId("head-dimensions")).toHaveAttribute("aria-pressed", "true");
  const first = await exported();
  expect(first).toHaveLength(2);

  // One by one: a click on it switches it off, a click where it was switches it on again.
  await controls.getByTestId("choose-dimensions").click();
  await expect(page.getByText(/^Dimensions: click one/)).toBeVisible();
  await clickAt(page, 480, 400);
  await shot(page, "20-one-off");
  expect(await exported()).toEqual([first[1]]);
  await clickAt(page, 480, 400);
  expect(await exported()).toEqual(first);
  await page.keyboard.press("Escape");
  await expect(controls.getByTestId("choose-dimensions")).toHaveAttribute("aria-pressed", "false");

  // The whole page's at once, one undo step.
  await controls.getByRole("button", { name: "Hide all" }).click();
  expect(await exported()).toEqual([]);
  await canvas(page).focus();
  await page.keyboard.press("Control+z");
  expect(await exported()).toEqual(first);

  // Only the first two heads'.
  await clickAt(page, 450, 400);
  await page.keyboard.down("Shift");
  await clickAt(page, 510, 400);
  await page.keyboard.up("Shift");
  await controls.getByRole("button", { name: "Only selected" }).click();
  await shot(page, "21-only-selected");
  expect(await exported()).toEqual([first[0]]);
  await controls.getByRole("button", { name: "Show selected" }).waitFor();
  await clickAt(page, 700, 500);
  await controls.getByRole("button", { name: "Show all" }).click();
  expect(await exported()).toEqual(first);

  // By kind.
  await controls.getByRole("checkbox", { name: "Between heads" }).click();
  expect(await exported()).toEqual([]);
  await controls.getByRole("checkbox", { name: "Between heads" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  expect(await exported()).toEqual(first);
});

// Founder 2026-12-30: smaller measurements, their numbers dragged up and down as in Bluebeam.
test("Numbers: one dragged with Select goes where it is put, alone, and stays there after a reload and in the PDF", async ({ page }) => {
  await openCalibrated(page);
  await openWay(page, 1);
  await chooseClass(page, "OH");
  await panel(page).getByRole("button", { name: "Head", exact: true }).click();
  // 3.5 and 4 m apart at 1:100 (99.2 and 113.4 pt).
  for (const x of [330, 429.2, 542.6]) await clickAt(page, x, 300);
  for (let i = 0; i < 4; i++) await page.getByRole("button", { name: "Zoom in", exact: true }).first().click();
  const rows = page.getByTestId("markups-list-row");
  await expect(rows).toHaveCount(3);
  // The number is over the middle of its line: 5 pt high, 0.7 of that up.
  const number = { x: 379.6, y: 303.7 };
  const hover = async (x: number, y: number) => {
    const at = await screenOf(page, x, y);
    await page.mouse.move(at.x - 3, at.y);
    await page.mouse.move(at.x, at.y);
    return at;
  };
  const cursor = () => canvas(page).evaluate((c) => getComputedStyle(c).cursor);
  await hover(379.6, 270);
  await page.keyboard.press("Escape");
  await shot(page, "number-1-before");
  await hover(number.x, number.y);
  await expect.poll(cursor).toBe("move");

  // Up by 20 pt, a little to the side on the way: it goes straight up.
  const from = await hover(number.x, number.y);
  const to = await screenOf(page, number.x + 1, number.y + 20);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await shot(page, "number-2-dragging");
  await page.mouse.up();
  await hover(number.x, number.y + 20);
  await expect.poll(cursor).toBe("move");
  await hover(number.x, number.y);
  await expect.poll(cursor).not.toBe("move");
  await expect(rows).toHaveCount(3);
  await shot(page, "number-3-after");

  // Undone and done again; there after a reload.
  await page.keyboard.press("Control+z");
  await hover(number.x, number.y);
  await expect.poll(cursor).toBe("move");
  await page.keyboard.press("Control+y");
  await hover(number.x, number.y + 20);
  await expect.poll(cursor).toBe("move");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await open(page);
  await expect(rows).toHaveCount(3);
  for (let i = 0; i < 4; i++) await page.getByRole("button", { name: "Zoom in", exact: true }).first().click();
  await page.keyboard.press("v");
  await hover(number.x, number.y + 20);
  await expect.poll(cursor).toBe("move");

  // In the PDF its box reaches up to the number; the other one's stays by its line.
  await page.getByRole("menubar").getByRole("menuitem", { name: "File" }).click();
  await page.getByRole("menuitem", { name: "Export" }).click();
  await page.getByRole("menuitem", { name: "Editable PDF…" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("dialog", { name: "Export editable PDF" }).getByRole("button", { name: "Export" }).click();
  const bytes = readFileSync(await (await download).path());
  if (SHOTS) writeFileSync(path.join(SHOTS, "number.pdf"), bytes);
  const annots = (await PDFDocument.load(bytes)).getPage(0).node.Annots()!;
  const tops = Array.from({ length: annots.size() }, (_, i) => annots.lookup(i, PDFDict))
    .filter((a) => String(a.get(PDFName.of("IT"))) === "/LineDimension")
    .map((a) => [(a.lookup(PDFName.of("Contents")) as PDFString | PDFHexString).decodeText(), Math.round(Number(String(a.lookup(PDFName.of("Rect"))).match(/[-\d.]+/g)![3]))] as const)
    .sort((a, b) => Number(a[0]) - Number(b[0]));
  expect(tops[0][1] - tops[1][1]).toBeGreaterThan(17);
  expect(tops[0][1]).toBeLessThan(332);
});
