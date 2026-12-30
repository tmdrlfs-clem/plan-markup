// @vitest-environment jsdom
// Switching site dimensions on and off: one by one (Choose), for the selection, or for the page (founder 2026-12-23).
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { factorForRatio, type Calibration } from "@/core/calibration/calibration";
import { markupSchema } from "@/core/schema/markup";
import { isHead } from "@/core/sprinkler/heads";
import { isPipe } from "@/core/sprinkler/pipes";
import { isWallDimension, wallDimension } from "@/core/sprinkler/wall-dimensions";
import { stampStore } from "@/features/tool-chest/stamp-store";
import { setTool, viewerStore, type LayerView, type SelectContext } from "@/features/viewer";

import { editorStore, markupsOf, resetEditor, setDocMarkups, setSelection } from "./editor-store";
import { SITE_DIMENSIONS_KEY, headDimensionsForPdf, headDimensionsOf, headDimensionsStore, rememberedDimensions, resetHeadDimensions, setDimensionKind, setHeadDimensionsOn, siteFigures } from "./head-dimensions";
import { headHazardStore, placeHeadAt } from "./head-place";
import { installMeasureTools, measurePainter } from "./measure-tool";
import { pipeSettingsStore, placePipe } from "./pipe-draw";
import { resetSelectTool } from "./select-tool";
import { HIDE_DIMENSIONS, MOVE_FIGURE, SHOW_DIMENSIONS, armDimensionPick, dimensionAt, pickingDimensions, switchDimensions } from "./site-dimensions";
import { activeUndoLabels, clearUndo, executeOp, undoActive } from "./undo-store";
import { wallLook } from "./wall-dimensions";

const SHA = "e".repeat(64);
const PAGE = `${SHA}:0`;
const k = factorForRatio(100);
const CAL: Calibration = { xFactor: k, yFactor: k, unit: "mm", precision: "0", source: "ratio", ratio: 100 };
const pt = (x: number, y: number) => ({ x: x / k, y: y / k });
const all = () => markupsOf(editorStore.getState(), SHA);
const heads = () => all().filter(isHead);
/** The lengths shown (mm), smallest first. */
const shown = () => headDimensionsOf(all()).map((m) => Math.round(Math.hypot(m.points[1].x - m.points[0].x, m.points[1].y - m.points[0].y) * k)).sort((a, b) => a - b);
const click = (x: number, y: number) => measurePainter.place(pt(x, y), { documentId: SHA, pageIndex: 0, tolerance: 2 });
let uninstall: () => void;

beforeEach(() => {
  viewerStore.setState({ tabId: "t1", documentId: SHA, openSeq: 1, pageIndex: 0, pages: [{ width: 842, height: 595, rotate: 0 }], calibrations: { [PAGE]: CAL } });
  setDocMarkups(SHA, []);
  uninstall = installMeasureTools();
  setTool("select");
  headHazardStore.setState({ hazard: "OH" });
  setHeadDimensionsOn(true);
  // Three heads in a row, 3.0 and 3.5 m apart.
  for (const x of [2000, 5000, 8500]) placeHeadAt(pt(x, 3000), SHA, 0);
});
afterEach(() => {
  uninstall();
  resetSelectTool({ clipboard: true });
  resetHeadDimensions();
  resetEditor();
  clearUndo();
  window.localStorage.clear();
  viewerStore.setState({ tabId: null, documentId: null, calibrations: {} });
});

describe("moving a figure (founder 2026-12-30, as in Bluebeam)", () => {
  const view: LayerView = {
    documentId: SHA,
    pageIndex: 0,
    toDevice: (p) => ({ x: p.x, y: -p.y }),
    devicePerPt: 1,
    dpr: 1,
    userUnit: 1,
    width: 842,
    height: 595,
    colors: { halo: "#ffffff", warning: "#b45309", fontFamily: "sans-serif", selection: "#ff7a1a" },
  };
  const ctx = (p: { x: number; y: number }, mods: Partial<SelectContext> = {}): SelectContext => ({ documentId: SHA, pageIndex: 0, view, device: { x: p.x, y: -p.y }, px: 0.25, tolerance: 1, shift: false, alt: false, ctrl: false, ...mods });
  const drag = (from: { x: number; y: number }, by: { x: number; y: number }, mods: Partial<SelectContext> = {}, end: "end" | "cancel" = "end") => {
    const to = { x: from.x + by.x, y: from.y + by.y };
    measurePainter.select!("start", from, ctx(from, mods));
    measurePainter.select!("move", { x: from.x + by.x / 2, y: from.y + by.y / 2 }, ctx(from, mods));
    measurePainter.select!("move", to, ctx(to, mods));
    measurePainter.select!(end, to, ctx(to, mods));
  };
  /** Where the figure of the distance `mm` long is: over the middle of its line, moved by its offset. */
  const figure = (mm: number) => {
    const m = headDimensionsOf(all()).find((d) => Math.round((d.points[1].x - d.points[0].x) * k) === mm)!;
    const o = m.captionOffset ?? { x: 0, y: 0 };
    return { x: (m.points[0].x + m.points[1].x) / 2 + o.x, y: m.points[0].y + m.style.width / 2 + m.style.fontSize * 0.7 + o.y };
  };

  it("a drag with Select moves the figure alone, straight up when near the middle, in one undo step", () => {
    const before = heads();
    const at = figure(3000);
    expect(measurePainter.cursorAt!(at, ctx(at))).toBe("move");
    drag(at, { x: 1, y: 14 }); // 1 pt to the side: within 8 px of the middle
    expect(figure(3000).x).toBeCloseTo(at.x, 1);
    expect(figure(3000).y).toBeCloseTo(at.y + 14, 1);
    expect(heads().map((h) => h.points)).toEqual(before.map((h) => h.points));
    expect(shown()).toEqual([3000, 3500]);
    expect(activeUndoLabels(editorStore.getState(), "t1").undo).toBe(MOVE_FIGURE);
    // Down through its line, and to the side when that is meant.
    drag(figure(3000), { x: 6, y: -30 });
    expect(figure(3000).x).toBeCloseTo(at.x + 6, 1);
    expect(figure(3000).y).toBeCloseTo(at.y - 16, 1);
    undoActive();
    undoActive();
    expect(figure(3000)).toEqual(at);
    expect(heads()).toEqual(before);
  });

  it("is kept with the head: saved, in the PDF, and with its line when the heads are moved", () => {
    const at = figure(3000);
    drag(at, { x: 0, y: 14 });
    for (const h of heads()) expect(markupSchema.parse(JSON.parse(JSON.stringify(h)))).toEqual(h);
    expect(headDimensionsForPdf(all(), new Set()).filter((m) => m.captionOffset).map((m) => Math.round(m.captionOffset!.y))).toEqual([14]);
    setDocMarkups(SHA, all().map((m) => (isHead(m) ? { ...m, points: m.points.map((p) => ({ x: p.x, y: p.y + 50 })) } : m)) as ReturnType<typeof all>);
    expect(figure(3000).y).toBeCloseTo(at.y + 64, 1);
  });

  it("a click on a figure is as if it were not there; Esc puts it back; Alt and Ctrl do not move it", () => {
    const at = figure(3000);
    const before = all();
    setSelection([heads()[0].id]);
    measurePainter.select!("start", at, ctx(at));
    measurePainter.select!("end", at, ctx(at));
    expect(editorStore.getState().selection.ids).toEqual([]);
    drag(at, { x: 0, y: 14 }, {}, "cancel");
    drag(at, { x: 0, y: 14 }, { alt: true });
    drag(at, { x: 0, y: 14 }, { ctrl: true });
    expect(all()).toEqual(before);
    expect(editorStore.getState().tools.captionDrag).toBeNull();
    // With Shift too, as other measurements' captions.
    drag(at, { x: 0, y: 14 }, { shift: true });
    expect(figure(3000).y).toBeCloseTo(at.y + 14, 1);
  });

  it("a wall distance's figure moves by itself: its wall end stays, and a pull on its line still moves the wall end", () => {
    executeOp({ kind: "markups.add", documentId: SHA, markups: [wallDimension({ x: 8500, y: 3000 }, { x: 8500, y: 0 }, PAGE, { x: k, y: k }, "2026-12-30T00:00:00.000Z")] }, "Add");
    const wall = () => all().find(isWallDimension)!;
    const drawn = () => wallLook(all())(wall()) as ReturnType<typeof wall>;
    const { points } = wall();
    // Read from the right: its figure is left of its line.
    const at = { x: points[0].x - drawn().style.width / 2 - drawn().style.fontSize * 0.7 + (drawn().captionOffset?.x ?? 0), y: (points[0].y + points[1].y) / 2 + (drawn().captionOffset?.y ?? 0) };
    // Locked, it stays, and the cursor says so.
    const unlocked = all();
    setDocMarkups(SHA, unlocked.map((m) => (isWallDimension(m) ? { ...m, locked: true } : m)));
    drag(at, { x: -20, y: 0 });
    expect(wall().captionOffset).toBeUndefined();
    expect(measurePainter.cursorAt!(at, ctx(at))).not.toBe("move");
    setDocMarkups(SHA, unlocked);
    drag(at, { x: -20, y: 0 });
    expect(wall().points).toEqual(points);
    expect(drawn().captionOffset!.x).toBeCloseTo(-20, 1);
    drag({ x: points[0].x, y: points[1].y + 10 }, { x: 0, y: -10 });
    expect(wall().points).not.toEqual(points);
  });
});

describe("Choose", () => {
  it("a click switches a dimension off, another on again, each one undo step", () => {
    expect(shown()).toEqual([3000, 3500]);
    armDimensionPick();
    expect(pickingDimensions()).toBe(true);
    expect(click(3500, 3000)).toBe("done");
    expect(shown()).toEqual([3500]);
    expect(activeUndoLabels(editorStore.getState(), "t1").undo).toBe(HIDE_DIMENSIONS);
    // Faint while choosing, so it can be found again.
    expect(siteFigures(all(), undefined, true).faint.map((m) => m.style.opacity)).toEqual([0.3]);
    expect(click(3500, 3000)).toBe("done");
    expect(activeUndoLabels(editorStore.getState(), "t1").undo).toBe(SHOW_DIMENSIONS);
    expect(shown()).toEqual([3000, 3500]);
    undoActive();
    expect(shown()).toEqual([3500]);
    undoActive();
    expect(shown()).toEqual([3000, 3500]);
    // Nothing there: nothing done.
    expect(click(3500, 9000)).toBe("ignored");
  });

  it("adds no head and no stamp, comes on with the dimensions, and ends with another tool", () => {
    setHeadDimensionsOn(false);
    armDimensionPick();
    expect(headDimensionsStore.getState().on).toBe(true);
    click(3500, 3000);
    expect(heads()).toHaveLength(3);
    setTool("select");
    expect(stampStore.getState().dimensions).toBe(false);
    expect(pickingDimensions()).toBe(false);
  });

  it("switches a wall distance off and on", () => {
    executeOp({ kind: "markups.add", documentId: SHA, markups: [wallDimension({ x: 2000, y: 3000 }, { x: 0, y: 3000 }, PAGE, { x: k, y: k }, "2026-12-23T00:00:00.000Z")] }, "Add");
    const wall = () => all().find(isWallDimension)!;
    armDimensionPick();
    expect(dimensionAt(pt(1000, 3000), SHA, 0, 2)?.markup.id).toBe(wall().id);
    click(1000, 3000);
    expect(wall().off).toBe(true);
    expect(wallLook(all())(wall())).toBeNull();
    expect(wallLook(all(), true)(wall())?.style.opacity).toBe(0.3);
    click(1000, 3000);
    expect(wall().off).toBeUndefined();
    expect(wallLook(all())(wall())).not.toBeNull();
  });
});

describe("Show, Hide and Only selected", () => {
  it("with nothing selected: all of the page's, in one undo step", () => {
    expect(switchDimensions("hide", SHA, 0)).toBe(2);
    expect(shown()).toEqual([]);
    expect(switchDimensions("hide", SHA, 0)).toBe(0);
    undoActive();
    expect(shown()).toEqual([3000, 3500]);
    switchDimensions("hide", SHA, 0);
    switchDimensions("show", SHA, 0);
    expect(shown()).toEqual([3000, 3500]);
  });

  it("the selected heads' only; heads stay as they were otherwise", () => {
    const [a, b, c] = heads();
    setSelection([a.id]);
    switchDimensions("hide", SHA, 0);
    expect(shown()).toEqual([3500]);
    setSelection([a.id, b.id]);
    switchDimensions("only", SHA, 0);
    expect(shown()).toEqual([3000]);
    expect(heads().map((h) => [h.points, h.head])).toEqual([a, b, c].map((h) => [h.points, h.head]));
  });

  it("a pipe's: along it, its ends and its heads; its heads do not come up again", () => {
    setDocMarkups(SHA, []);
    pipeSettingsStore.setState({ spacing: null, first: 500 });
    placePipe(pt(1000, 6000), pt(10000, 6000), SHA, 0);
    const before = shown();
    expect(before.length).toBeGreaterThan(3);
    const n = all().length;
    setSelection([all().find(isPipe)!.id]);
    switchDimensions("hide", SHA, 0);
    expect(shown()).toEqual([]);
    expect(all()).toHaveLength(n);
    pipeSettingsStore.setState({ first: 0 });
  });
});

describe("by kind", () => {
  it("each kind on its own, remembered in this browser", () => {
    setDimensionKind("heads", false);
    expect(shown()).toEqual([]);
    expect(JSON.parse(window.localStorage.getItem(SITE_DIMENSIONS_KEY)!)).toMatchObject({ on: true, kinds: { heads: false, walls: true, pipes: true } });
    expect(rememberedDimensions().kinds.heads).toBe(false);
    setDimensionKind("heads", true);
    expect(shown()).toEqual([3000, 3500]);
  });
});
