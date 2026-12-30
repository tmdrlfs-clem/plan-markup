import { describe, expect, it, vi } from "vitest";

vi.mock("./tool-layout-actions", () => ({ setToolLayout: vi.fn() }));

import { dragEndLayout, dragOverLayout, surfaceDropId } from "./rearrange-tools";
import {
  DEFAULT_LAYOUT,
  LAYOUT_ITEMS,
  TOOL_GROUPS,
  addSeparator,
  defaultLayout,
  groupsOf,
  moveItem,
  normalizeLayout,
  removeSeparator,
  setAllHidden,
  setHidden,
  shownItems,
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

  it("founder 2026-12-30: no tool is in two groups, and the pointer tools are on the toolbar", () => {
    const all = [...TOOL_GROUPS.toolbar, ...TOOL_GROUPS.rail].flatMap((g) => g.ids);
    expect(new Set(all).size).toBe(all.length);
    for (const id of ["select", "pan", "zoom", "snapshot", "capture", "selectarea", "flatten", "unflatten", "remove-colour"]) expect(DEFAULT_LAYOUT.toolbar).toContain(id);
  });

  // A layout as it was stored before that day: several tools shared a button ("slot:...").
  const formerToolbar = "new open save print sep:t1 undo redo sep:t2 cut copy paste delete format-painter sep:t3 summary sep:t4 zoom-out zoom-in fit-page fit-width rotate-ccw rotate-cw".split(" ");
  const formerRail = "select pan zoom snapshot capture selectarea sep:r1 slot:lines sep:r2 rectangle ellipse slot:clouds slot:text slot:textmark pen highlight image attachment stamp revision legend sep:r3 slot:measure sep:r4 slot:cover sep:r5 sprinkler-zone".split(" ");

  it("a layout from before then becomes the new one, its hidden tools still hidden", () => {
    const stored = { toolbar: formerToolbar, rail: formerRail, hidden: ["pen", "area"] };
    expect(normalizeLayout(stored)).toEqual({ ...defaultLayout(), hidden: ["pen", "area"] });
    expect(normalizeLayout({ ...stored, hidden: ["slot:cover"] }).hidden).toEqual(["whiteout", "whiteoutpolygon", "eraser"]);
  });

  it("keeps a toolbar the user had arranged, with the new groups put in, and a command moved to the rail", () => {
    const toolbar = ["pen", ...formerToolbar.filter((id) => id !== "summary")];
    const layout = normalizeLayout({ toolbar, rail: [...formerRail.filter((id) => id !== "pen"), "summary"], hidden: [] });
    expect(layout.toolbar[0]).toBe("pen");
    expect(layout.rail).not.toContain("pen");
    expect(layout.rail.at(-1)).toBe("summary");
    expect(layout.toolbar.indexOf("select")).toBeGreaterThan(layout.toolbar.indexOf("redo"));
    expect(layout.toolbar.indexOf("select")).toBeLessThan(layout.toolbar.indexOf("cut"));
    expect(layout.toolbar.indexOf("flatten")).toBeGreaterThan(layout.toolbar.indexOf("format-painter"));
    const ids = [...layout.toolbar, ...layout.rail];
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of LAYOUT_ITEMS) expect(ids, id).toContain(id);
    expect(normalizeLayout(JSON.parse(JSON.stringify(layout)))).toEqual(layout);
  });

  it("drops unknown ids and repeats, and never hides Select", () => {
    const layout = normalizeLayout({ ...defaultLayout(), toolbar: ["open", "open", "nope", ...DEFAULT_LAYOUT.toolbar], hidden: ["select", "pen", "pen", "bogus"] });
    expect(layout.toolbar.filter((id) => id === "open")).toHaveLength(1);
    expect(layout.toolbar).not.toContain("nope");
    expect(layout.hidden).toEqual(["pen"]);
  });

  it("puts a tool the layout does not know yet after the item it follows by default", () => {
    const stored = defaultLayout();
    stored.toolbar = stored.toolbar.filter((id) => id !== "snapshot");
    const layout = normalizeLayout(stored);
    expect(layout.toolbar.indexOf("snapshot")).toBe(layout.toolbar.indexOf("zoom") + 1);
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
    expect(stepItem(layout, "rectangle", 1).rail.indexOf("rectangle")).toBe(layout.rail.indexOf("cloud"));
    layout = stepItem(layout, "rectangle", 1, false);
    expect(layout.rail.indexOf("rectangle")).toBe(defaultLayout().rail.indexOf("ellipse"));
    expect(stepItem(layout, "line", -1)).toBe(layout);
  });

  it("hides one tool, or a whole group but for Select", () => {
    const layout = setHidden(defaultLayout(), "area", true);
    expect(shownItems(layout, "rail")).not.toContain("area");
    expect(shownItems(layout, "rail")).toContain("count");
    expect(setHidden(layout, "select", true)).toBe(layout);
    const pointer = groupsOf(layout, "toolbar").find((g) => g.name === "Select and move")!;
    const without = setAllHidden(layout, pointer.ids, true);
    expect(shownItems(without, "toolbar").filter((id) => pointer.ids.includes(id))).toEqual(["select"]);
    expect(setAllHidden(without, pointer.ids, false).hidden).toEqual(["area"]);
  });

  it("names each group after the default group most of its tools are from", () => {
    const names = (surface: "toolbar" | "rail", layout = defaultLayout()) => groupsOf(layout, surface).map((g) => g.name);
    expect(names("rail")).toEqual(TOOL_GROUPS.rail.map((g) => g.name));
    expect(names("toolbar")).toEqual(TOOL_GROUPS.toolbar.map((g) => g.name));
    const moved = moveItem(defaultLayout(), "pen", "rail", 1);
    expect(names("rail", moved)[0]).toBe("Lines");
    const added = addSeparator(defaultLayout(), "rail");
    expect(groupsOf(added, "rail").at(-1)).toEqual({ separator: added.rail.at(-1), name: "Empty group", ids: [] });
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
    const layout = dragEndLayout(defaultLayout(), "legend", "line");
    expect(layout.rail[0]).toBe("legend");
  });

  it("scoped ids (the dialog's rows) work the same", () => {
    const layout = dragEndLayout(defaultLayout(), "row:legend", "row:line", "row:");
    expect(layout.rail[0]).toBe("legend");
    expect(dragOverLayout(defaultLayout(), "row:pen", surfaceDropId("toolbar", "row:"), "row:").toolbar.at(-1)).toBe("pen");
  });
});
