// @vitest-environment jsdom
// Switching site dimensions on and off: one by one (Choose), for the selection, or for the page (founder 2026-12-23).
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { factorForRatio, type Calibration } from "@/core/calibration/calibration";
import { isHead } from "@/core/sprinkler/heads";
import { isPipe } from "@/core/sprinkler/pipes";
import { isWallDimension, wallDimension } from "@/core/sprinkler/wall-dimensions";
import { stampStore } from "@/features/tool-chest/stamp-store";
import { setTool, viewerStore } from "@/features/viewer";

import { editorStore, markupsOf, resetEditor, setDocMarkups, setSelection } from "./editor-store";
import { SITE_DIMENSIONS_KEY, headDimensionsOf, headDimensionsStore, rememberedDimensions, resetHeadDimensions, setDimensionKind, setHeadDimensionsOn, siteFigures } from "./head-dimensions";
import { headHazardStore, placeHeadAt } from "./head-place";
import { installMeasureTools, measurePainter } from "./measure-tool";
import { pipeSettingsStore, placePipe } from "./pipe-draw";
import { resetSelectTool } from "./select-tool";
import { HIDE_DIMENSIONS, SHOW_DIMENSIONS, armDimensionPick, dimensionAt, pickingDimensions, switchDimensions } from "./site-dimensions";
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
  headHazardStore.setState({ hazard: "OH1" });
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
    pipeSettingsStore.setState({ spacing: null, first: 500, heads: "along" });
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
