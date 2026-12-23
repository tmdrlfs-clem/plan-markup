// @vitest-environment jsdom
// The Sprinkler panel's To walls: distances from heads to the drawing's walls, put right by dragging an end.
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { toastStore } from "@/components/ui/toast-store";
import { factorForRatio, type Calibration } from "@/core/calibration/calibration";
import { headCentre, isHead } from "@/core/sprinkler/heads";
import { isWallDimension, type WallDimension } from "@/core/sprinkler/wall-dimensions";
import { setTool, viewerStore, type LayerView, type SelectContext } from "@/features/viewer";
import { registerViewerEngine, type ViewerCommandTarget } from "@/features/viewer/viewer-commands";

import { editorStore, gestureMarkups, markupsOf, resetEditor, setDocMarkups, setSelection } from "./editor-store";
import { handlesOf } from "./handles";
import { resetHeadDimensions } from "./head-dimensions";
import { headHazardStore, placeHeadAt } from "./head-place";
import { installMeasureTools, measurePainter } from "./measure-tool";
import { MOVE_WALL_END, resetSelectTool, selectionKey } from "./select-tool";
import { activeUndoLabels, clearUndo, undoActive } from "./undo-store";
import { ADD_WALL_DISTANCES, WALLS_NONE_FOUND, WALLS_NO_HEADS, WALLS_NO_LINES, measureToWalls, wallLook, wallsDuring } from "./wall-dimensions";

const SHA = "f".repeat(64);
const PAGE = `${SHA}:0`;
const k = factorForRatio(100);
const CAL: Calibration = { xFactor: k, yFactor: k, unit: "mm", precision: "0", source: "ratio", ratio: 100 };

/** A room (mm) with double walls, x 0 to 10 m and y 0 to 5 m, and a bulkhead line at x = 600. */
const lines = [...[0, 100].flatMap((o) => [[-o, -500, -o, 5500], [10000 + o, -500, 10000 + o, 5500], [-500, -o, 10500, -o], [-500, 5000 + o, 10500, 5000 + o]]), [600, 0, 600, 5000]];
let linework: { coords: Float64Array; count: number } | null;
let unregister: () => void;
let uninstall: () => void;

const view: LayerView = {
  documentId: SHA,
  pageIndex: 0,
  userUnit: 1,
  toDevice: (p) => ({ x: p.x, y: -p.y }),
  devicePerPt: 1,
  dpr: 1,
  width: 1000,
  height: 1000,
  colors: { halo: "#ffffff", warning: "#8a6400", selection: "#ff7a1a", fontFamily: "sans-serif" },
};
const ctx = (device = { x: -9999, y: -9999 }, mods: Partial<SelectContext> = {}): SelectContext => ({ documentId: SHA, pageIndex: 0, view, device, px: 1, tolerance: 3, shift: false, alt: false, ctrl: false, ...mods });
const pt = (x: number, y: number) => ({ x: x / k, y: y / k });
const all = () => markupsOf(editorStore.getState(), SHA);
const walls = () => all().filter(isWallDimension);
const place = (x: number, y: number) => placeHeadAt(pt(x, y), SHA, 0);
const mm = (w: WallDimension) => w.points.slice(0, 2).map((p) => [Math.round(p.x * k), Math.round(p.y * k)]);
const measure = () => measureToWalls(SHA, 0);
const drag = (from: { x: number; y: number }, to: { x: number; y: number }, during: () => void = () => undefined, mods: Partial<SelectContext> = {}) => {
  measurePainter.select!("start", from, ctx({ x: from.x, y: -from.y }, mods));
  measurePainter.select!("move", { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, ctx(undefined, mods));
  measurePainter.select!("move", to, ctx(undefined, mods));
  during();
  measurePainter.select!("end", to, ctx(undefined, mods));
};

beforeEach(() => {
  linework = { coords: new Float64Array(lines.flat().map((v) => v / k)), count: lines.length };
  unregister = registerViewerEngine({ linework: () => linework, focusCanvas: () => undefined } as unknown as ViewerCommandTarget);
  viewerStore.setState({ tabId: "t1", documentId: SHA, openSeq: 1, pageIndex: 0, pages: [{ width: 842, height: 595, rotate: 0 }], calibrations: { [PAGE]: CAL } });
  setDocMarkups(SHA, []);
  uninstall = installMeasureTools();
  setTool("select");
  headHazardStore.setState({ hazard: "OH1" });
  toastStore.setState({ visible: [], queue: [] });
});
afterEach(() => {
  uninstall();
  unregister();
  resetSelectTool({ clipboard: true });
  resetHeadDimensions();
  resetEditor();
  clearUndo();
  viewerStore.setState({ tabId: null, documentId: null, calibrations: {} });
});

describe("To walls", () => {
  it("measures the page's heads to the walls round them, in one undo step; again adds none", () => {
    place(1900, 1900);
    place(5500, 1900);
    expect(measure()).toBe(4);
    expect(walls().map(mm)).toEqual([
      [[1900, 1900], [0, 1900]],
      [[1900, 1900], [1900, 0]],
      [[1900, 1900], [1900, 5000]],
      [[5500, 1900], [10000, 1900]],
    ]);
    expect(activeUndoLabels(editorStore.getState(), "t1").undo).toBe(ADD_WALL_DISTANCES);
    expect(measure()).toBe(0);
    expect(toastStore.getState().visible.map((t) => t.title)).toContain(WALLS_NONE_FOUND);
    undoActive();
    expect(walls()).toEqual([]);
  });

  it("only the selected heads when there are any", () => {
    place(1900, 1900);
    place(5500, 1900);
    setSelection([all()[1].id]);
    measure();
    expect(new Set(walls().map((w) => mm(w)[0][0]))).toEqual(new Set([5500]));
  });

  it("says why when it cannot", () => {
    const said = () => toastStore.getState().visible.map((t) => t.title);
    measure();
    expect(said()).toContain(WALLS_NO_HEADS);
    place(1900, 1900);
    linework = null;
    measure();
    expect(said()).toContain(WALLS_NO_LINES);
  });

  it("a drawing of single lines: the nearest long line each way", () => {
    linework = { coords: new Float64Array([[0, 0, 0, 5000], [10000, 0, 10000, 5000]].flat().map((v) => v / k)), count: 2 };
    place(1900, 1900);
    expect(measure()).toBe(1);
    expect(mm(walls()[0])).toEqual([[1900, 1900], [0, 1900]]);
  });
});

describe("a wall distance", () => {
  const left = () => walls().find((w) => mm(w)[1][1] === mm(w)[0][1])!;
  beforeEach(() => {
    place(1900, 1900);
    measure();
  });

  it("dragged by its end, stops at another line; the head keeps the other end; undo", () => {
    setSelection([left().id]);
    const h = handlesOf([left()], view)!;
    expect(h.handles.map((x) => x.kind === "vertex" && x.index)).toEqual([1]);
    drag(pt(0, 1900), { x: 610 / k, y: 1900 / k + 20 });
    expect(mm(left())).toEqual([[1900, 1900], [600, 1900]]);
    expect(activeUndoLabels(editorStore.getState(), "t1").undo).toBe(MOVE_WALL_END);
    undoActive();
    expect(mm(left())[1]).toEqual([0, 1900]);
  });

  it("pulled by its line does the same, and arrow keys leave it", () => {
    drag(pt(900, 1900), { x: 900 / k + 17, y: 1900 / k });
    expect(mm(left())).toEqual([[1900, 1900], [600, 1900]]);
    setSelection([left().id]);
    selectionKey({ kind: "nudge", dx: 5, dy: 5 }, ctx());
    selectionKey({ kind: "nudge-end" }, ctx());
    expect(mm(left())).toEqual([[1900, 1900], [600, 1900]]);
  });

  it("follows its head as it is dragged and after; the wall stays", () => {
    const head = all().find(isHead)!;
    drag(headCentre(head), pt(1500, 1700), () => {
      const now = gestureMarkups(editorStore.getState(), SHA, all());
      const shown = wallsDuring(all(), now).filter(isWallDimension);
      expect(mm(shown.find((w) => w.id === left().id)!)).toEqual([[1500, 1700], [0, 1700]]);
    });
    expect(mm(left())).toEqual([[1500, 1700], [0, 1700]]);
    // Moved with everything selected: the same.
    setSelection(all().map((m) => m.id));
    drag(headCentre(all().find(isHead)!), pt(1800, 1700));
    expect(mm(left())).toEqual([[1800, 1700], [0, 1700]]);
  });

  it("goes with its head, comes back with undo, and is not copied with it", () => {
    const before = all();
    setSelection([before.find(isHead)!.id]);
    selectionKey({ kind: "delete" }, ctx());
    expect(all()).toEqual([]);
    undoActive();
    expect(all()).toEqual(before);
    setSelection(before.map((m) => m.id));
    selectionKey({ kind: "copy" }, ctx());
    selectionKey({ kind: "paste", at: pt(6000, 3000), inPlace: false }, ctx());
    expect(all().filter(isHead)).toHaveLength(2);
    expect(walls()).toHaveLength(before.length - 1);
  });

  it("is drawn red over the class's maximum", () => {
    const look = wallLook(all());
    const color = (w: WallDimension) => look(w)!.style.color;
    const down = walls().find((w) => mm(w)[1][1] === 5000)!;
    expect(color(down)).toBe("#c8243a");
    expect(color(left())).toBe(left().style.color);
  });
});
