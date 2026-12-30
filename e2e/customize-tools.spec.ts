// Manage tools (founder 2026-11-24, 2026-12-30) on the production build:
// Rearrange tools drags a rail tool onto the Document toolbar with the mouse;
// Manage tools hides a tool or a group and drags a command onto the rail. Both
// survive a reload with this browser's copy cleared (the profile has them).
// axe-core in both modes (no serious or critical violations). Each test signs
// in as its own isolated account (helpers.ts), so no other spec sees a change.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { signIn } from "./helpers";

const doc = (page: Page) => page.getByRole("toolbar", { name: "Document" });
const rail = (page: Page) => page.getByRole("toolbar", { name: "Drawing tools" });

async function seriousViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id);
}

/** A mouse drag in small steps (the drag starts after a few pixels). */
async function drag(page: Page, from: Locator, to: Locator) {
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 - 8, a.y + a.height / 2, { steps: 4 });
  await page.mouse.move(b.x + b.width / 4, b.y + b.height / 2, { steps: 20 });
  await page.mouse.move(b.x + b.width / 4 + 1, b.y + b.height / 2, { steps: 2 });
  await page.mouse.up();
}

/** Reload with this browser's copy gone: what shows comes from the profile. */
async function reloadFromProfile(page: Page) {
  // The profile is written a moment after the change.
  await page.waitForTimeout(1500);
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) if (key.startsWith("pm.toolLayout.")) localStorage.removeItem(key);
  });
  await page.reload();
  await expect(doc(page)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/sign-in");
  await signIn(page, "admin@plan-markup.test");
  await expect(page).toHaveURL("/workspace");
});

test("Rearrange tools: drag Pen from the rail onto the toolbar; it stays there after a reload", async ({ page }) => {
  await page.getByRole("menubar", { name: "Main menu" }).getByRole("menuitem", { name: "View" }).click();
  await page.getByRole("menuitem", { name: "Rearrange tools" }).click();
  const bar = page.getByRole("region", { name: "Rearranging tools" });
  await expect(bar).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);

  await drag(page, page.getByRole("button", { name: "Move Pen" }), page.getByRole("button", { name: "Move Save" }));
  await expect(page.getByTestId("rearrange-toolbar").getByRole("button", { name: "Move Pen" })).toBeVisible();
  // dnd-kit swallows clicks for 50 ms after a drop (so the drop is no click); a person never clicks that fast.
  await page.waitForTimeout(150);
  await bar.getByRole("button", { name: "Done" }).click();
  await expect(bar).toBeHidden();
  await expect(doc(page).getByRole("radio", { name: "Pen" })).toBeVisible();
  await expect(rail(page).getByRole("radio", { name: "Pen" })).toHaveCount(0);

  await reloadFromProfile(page);
  await expect(doc(page).getByRole("radio", { name: "Pen" })).toBeVisible();
  await expect(rail(page).getByRole("radio", { name: "Pen" })).toHaveCount(0);
});

test("Manage tools: hide Area and the Shapes group, drag Print onto the rail; all kept on the profile", async ({ page }) => {
  // Every tool is on the screen without scrolling, on a low laptop screen and on a tall one.
  for (const size of [{ width: 1366, height: 728 }, { width: 1600, height: 900 }]) {
    await page.setViewportSize(size);
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/rail-${size.height}.png` });
    for (const name of ["Line", "Dynamic fill", "Sprinkler tools"]) await expect(rail(page).getByRole("radio", { name, exact: true })).toBeInViewport({ ratio: 1 });
  }
  await page.getByRole("button", { name: "Manage tools" }).click();
  const dialog = page.getByRole("dialog", { name: "Manage tools" });
  await expect(dialog).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
  await dialog.getByRole("checkbox", { name: "Area", exact: true }).click();
  await expect(dialog.getByRole("checkbox", { name: "Area", exact: true })).not.toBeChecked();
  await dialog.getByRole("checkbox", { name: "All of Shapes" }).click();
  await drag(page, dialog.getByRole("button", { name: "Move Print…" }), dialog.getByRole("button", { name: "Move Line", exact: true }));
  await expect(dialog.getByRole("list", { name: "Tools, on the right" }).getByRole("checkbox", { name: "Print…" })).toBeVisible();
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/manage-tools.png` });
  // dnd-kit swallows clicks for 50 ms after a drop.
  await page.waitForTimeout(150);
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toBeHidden();
  await expect(rail(page).getByRole("button", { name: "Print…" })).toBeVisible();
  await expect(doc(page).getByRole("button", { name: "Print…" })).toHaveCount(0);

  await reloadFromProfile(page);
  await expect(rail(page).getByRole("button", { name: "Print…" })).toBeVisible();
  for (const name of ["Area", "Rectangle", "Cloud"]) await expect(rail(page).getByRole("radio", { name, exact: true })).toHaveCount(0);
  await page.getByRole("menubar", { name: "Main menu" }).getByRole("menuitem", { name: "Settings" }).click();
  await page.getByRole("menuitem", { name: "Manage tools…" }).click();
  await expect(dialog.getByRole("checkbox", { name: "Area", exact: true })).not.toBeChecked();
  // Reset puts the default back (and offers Undo).
  await dialog.getByRole("button", { name: "Reset to default" }).click();
  await expect(dialog.getByRole("checkbox", { name: "Area", exact: true })).toBeChecked();
});
