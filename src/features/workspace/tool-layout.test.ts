import { describe, expect, it, vi } from "vitest";

vi.mock("./tool-layout-actions", () => ({ setToolLayout: vi.fn() }));

import { dragEndLayout, dragOverLayout, surfaceDropId } from "./rearrange-tools";
import {
  DEFAULT_LAYOUT,
  SLOT_MEMBERS,
  addSeparator,
  defaultLayout,
  isShown,
  moveItem,
  normalizeLayout,
  removeSeparator,
  setHidden,
  shownItems,
  shownMembers,
  stepItem,
  switchSurface,
} from "./tool-layout";

describe("normalizeLayout", () => {
  it("is the default layout for nothing stored or something unreadable", () => {
    expect(normalizeLayout(null)).toEqual(defaultLayout());
    expect(normalizeLayout("x")).toEqual(defaultLayout());
    expect(normalizeLayout({ toolbar: 3 })).toEqual(defaultLayout());
  });

  it("keeps a stored order and surface", () => {
    const stored = moveItem(defaultLayout(), "rectangle", "toolbar", 0);
    expect(normalizeLayout(JSON.parse(JSON.stringify(stored)))).toEqual(stored);
  });

  it("founder 2026-12-30: the default rail fills both its columns, and a stored rail nobody rearranged follows it", () => {
    let run = 0;
    for (const id of [...DEFAULT_LAYOUT.rail, "sep:end"]) {
      if (!id.startsWith("sep:")) run += 1;
      else {
        expect(run % 2, id).toBe(0);
        run = 0;
      }
    }
    const former = "select pan zoom snapshot capture selectarea sep:r1 slot:lines sep:r2 rectangle ellipse slot:clouds slot:text slot:textmark pen highlight image attachment stamp revision legend sep:r3 slot:measure sep:r4 slot:cover sep:r5 sprinkler-zone".split(" ");
    const stored = { ...defaultLayout(), rail: former, hidden: ["pen"] };
    expect(normalizeLayout(stored)).toEqual({ ...defaultLayout(), hidden: ["pen"] });
    const own = [...former.slice(1), "select"];
    expect(normalizeLayout({ ...stored, rail: own }).rail).toEqual(own);
  });

  it("drops unknown ids and repeats, and never hides Select", () => {
    const layout = normalizeLayout({ ...defaultLayout(), toolbar: ["open", "open", "nope", ...DEFAULT_LAYOUT.toolbar], hidden: ["select", "pen", "pen", "bogus"] });
    expect(layout.toolbar.filter((id) => id === "open")).toHaveLength(1);
    expect(layout.toolbar).not.toContain("nope");
    expect(layout.hidden).toEqual(["pen"]);
  });

  it("puts a tool the layout does not know yet after the item it follows by default", () => {
    const stored = defaultLayout();
    stored.rail = stored.rail.filter((id) => id !== "snapshot");
    const layout = normalizeLayout(stored);
    expect(layout.rail.indexOf("snapshot")).toBe(layout.rail.indexOf("zoom") + 1);
  });

  it("puts it first when none of the items before it is on its surface", () => {
    const stored = defaultLayout();
    stored.toolbar = stored.toolbar.filter((id) => id !== "new" && id !== "open");
    stored.rail = ["open", ...stored.rail];
    const layout = normalizeLayout(stored);
    expect(layout.toolbar[0]).toBe("new");
    expect(layout.rail[0]).toBe("open");
  });
});

describe("layout changes", () => {
  it("moves a rail tool onto the toolbar and back", () => {
    let layout = switchSurface(defaultLayout(), "pen");
    expect(layout.toolbar.at(-1)).toBe("pen");
    expect(layout.rail).not.toContain("pen");
    layout = switchSurface(layout, "pen");
    expect(layout.rail.at(-1)).toBe("pen");
  });

  it("steps past hidden items on the screen, and over them in the dialog", () => {
    let layout = setHidden(defaultLayout(), "ellipse", true);
    expect(stepItem(layout, "rectangle", 1).rail.indexOf("rectangle")).toBe(layout.rail.indexOf("slot:clouds"));
    layout = stepItem(layout, "rectangle", 1, false);
    expect(layout.rail.indexOf("rectangle")).toBe(defaultLayout().rail.indexOf("ellipse"));
    expect(stepItem(layout, "select", -1)).toBe(layout);
  });

  it("hides a whole slot, or its tools one by one", () => {
    let layout = setHidden(defaultLayout(), "area", true);
    expect(shownMembers(layout, "slot:measure")).not.toContain("area");
    expect(isShown(layout, "slot:measure")).toBe(true);
    for (const id of SLOT_MEMBERS["slot:cover"]) layout = setHidden(layout, id, true);
    expect(isShown(layout, "slot:cover")).toBe(false);
    expect(shownItems(layout, "rail")).not.toContain("slot:cover");
    expect(setHidden(layout, "select", true)).toBe(layout);
  });

  it("shows separators only between shown items (all of them while rearranging)", () => {
    let layout = defaultLayout();
    for (const id of ["new", "open", "save", "print"]) layout = setHidden(layout, id, true);
    expect(shownItems(layout, "toolbar")[0]).toBe("undo");
    layout = addSeparator(layout, "toolbar");
    expect(shownItems(layout, "toolbar").at(-1)).toBe("rotate-cw");
    expect(shownItems(layout, "toolbar", true).at(-1)).toMatch(/^sep:u/);
    const added = layout.toolbar.at(-1)!;
    expect(removeSeparator(layout, added).toolbar).not.toContain(added);
  });
});

describe("drag rules", () => {
  it("dragging over the other surface moves the item there, before the item under it", () => {
    const layout = dragOverLayout(defaultLayout(), "pen", "save");
    expect(layout.toolbar.indexOf("pen")).toBe(layout.toolbar.indexOf("save") - 1);
    expect(layout.rail).not.toContain("pen");
  });

  it("dropping on an empty surface puts it at the end", () => {
    const start = { ...defaultLayout(), toolbar: [] as string[] };
    const layout = dragEndLayout(start, "open", surfaceDropId("toolbar"));
    expect(layout.toolbar).toEqual([]);
    const moved = dragEndLayout(start, "pen", surfaceDropId("toolbar"));
    expect(moved.toolbar).toEqual(["pen"]);
  });

  it("dropping on the same surface reorders", () => {
    const layout = dragEndLayout(defaultLayout(), "legend", "select");
    expect(layout.rail[0]).toBe("legend");
  });

  it("scoped ids (the dialog's rows) work the same", () => {
    const layout = dragEndLayout(defaultLayout(), "row:legend", "row:select", "row:");
    expect(layout.rail[0]).toBe("legend");
    expect(dragOverLayout(defaultLayout(), "row:pen", surfaceDropId("toolbar", "row:"), "row:").toolbar.at(-1)).toBe("pen");
  });
});
