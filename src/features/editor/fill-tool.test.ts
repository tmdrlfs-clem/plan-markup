import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { toastStore } from "@/components/ui/toast-store";
import { factorForRatio, pageIdOf, type Calibration } from "@/core/calibration/calibration";
import { setTool, viewerStore, type LayerView, type PressContext } from "@/features/viewer";

import { editorStore, markupsOf, resetEditor } from "./editor-store";
import {
  FILL_LEAKED,
  FILL_NO_LINES,
  FILL_OUTSIDE,
  FILL_WALLS_ALL,
  FILL_WALLS_MISS,
  FILL_WALLS_NONE_HERE,
  FILL_WALLS_TIP,
  fillAreaUser,
  fillFrames,
  fillOf,
  resetFillWalls,
  wallsOf,
} from "./fill-tool";
import { ADD_AREA, installMeasureTools, measurePainter } from "./measure-tool";
import { activeUndoLabels, clearUndo } from "./undo-store";

const SHA = "f".repeat(64);
const PAGE = pageIdOf(SHA, 0);
const cal: Calibration = { xFactor: factorForRatio(100), yFactor: factorForRatio(100), unit: "mm", precision: "0", source: "ratio", ratio: 100 };

const view: LayerView = {
  documentId: SHA,
  pageIndex: 0,
  userUnit: 1,
  toDevice: (p) => ({ x: p.x, y: -p.y }),
  devicePerPt: 1,
  dpr: 1,
  width: 0,
  height: 0,
  colors: { halo: "#ffffff", warning: "#8a6400", selection: "#ff7a1a", fontFamily: "sans-serif" },
};

/** snap.pdf's rectangle (100, 100)-(300, 250) as linework; an optional gap in its bottom edge. */
function segments(gap = false): PressContext["segments"] {
  const lines = gap
    ? [100, 100, 180, 100, 220, 100, 300, 100]
    : [100, 100, 300, 100];
  const coords = [...lines, 300, 100, 300, 250, 300, 250, 100, 250, 100, 250, 100, 100];
  return { coords, count: coords.length / 4 };
}

const at = (segs: PressContext["segments"] = segments()): PressContext => ({
  documentId: SHA,
  pageIndex: 0,
  view,
  window: { x0: 0, y0: 0, x1: 400, y1: 300 },
  cell: 2,
  segments: segs,
});

let frames: (() => void)[] = [];
let clock = 0;
const realFrames = { ...fillFrames };
function runFrames(n: number): void {
  for (let i = 0; i < n && frames.length; i++) {
    clock += 16;
    frames.shift()!();
  }
}
const toasts = () => [...toastStore.getState().visible, ...toastStore.getState().queue].map((t) => t.title);

let uninstall: () => void;
beforeEach(() => {
  frames = [];
  clock = 0;
  fillFrames.request = (cb) => frames.push(cb);
  fillFrames.cancel = () => {
    frames = [];
  };
  fillFrames.now = () => clock;
  toastStore.setState({ visible: [], queue: [] });
  viewerStore.setState({ tabId: "t1", documentId: SHA, openSeq: 1, pageIndex: 0, calibrations: { [PAGE]: cal } });
  uninstall = installMeasureTools();
  setTool("fill");
});
afterEach(() => {
  uninstall();
  resetFillWalls();
  Object.assign(fillFrames, realFrames);
  setTool("select");
  resetEditor();
  clearUndo();
  viewerStore.setState({ tabId: null, documentId: null, calibrations: {} });
});

describe("Dynamic fill (Story 4.10)", () => {
  it("a click fills the whole room at once (founder 2026-12-11); Enter adds it as an area with the room's corners ('Add area')", () => {
    measurePainter.press!("start", { x: 200, y: 175 }, at(), "grow");
    expect(editorStore.getState().tools.drawing?.tool).toBe("fill");
    expect(activeUndoLabels(editorStore.getState(), "t1").undo).toBe("Fill stroke");
    const full = fillOf(PAGE)!.count;
    expect(full).toBeGreaterThan(7000);
    expect(fillOf(PAGE)!.growing).toBe(false);
    expect(frames).toHaveLength(0); // nothing left to spread: no frames
    measurePainter.press!("end", { x: 200, y: 175 }, at(), "grow");
    // The live area beside the pointer.
    expect(measurePainter.paintActive(recorderCtx(), view, { x: 200, y: 175 })).toMatch(/ m²$/);
    expect(measurePainter.finish()).toBe("done");
    const [m] = markupsOf(editorStore.getState(), SHA);
    expect(m).toMatchObject({ type: "area", pageId: PAGE });
    // The outline on the walls: exactly the rectangle's four corners.
    const corners = m.type === "area" ? m.points.map((p) => `${+p.x.toFixed(6)},${+p.y.toFixed(6)}`).sort() : [];
    expect(corners).toEqual(["100,100", "100,250", "300,100", "300,250"]);
    expect(activeUndoLabels(editorStore.getState(), "t1").undo).toBe(ADD_AREA);
    expect(measurePainter.paintStatic(recorderCtx(), view)).toEqual(["37.34 m², P 24694 mm"]);
    expect(editorStore.getState().tools.drawing).toBeNull();
  });

  it("a click that leaks through a gap is taken back and says how to close the room; Enter adds nothing", () => {
    measurePainter.press!("start", { x: 200, y: 175 }, at(segments(true)), "grow");
    expect(toasts()).toContain(FILL_LEAKED);
    // Taken back at once: not stuck leaked, nothing filled.
    expect(fillOf(PAGE)!.leaked).toBe(false);
    expect(fillOf(PAGE)!.count).toBe(0);
    // The rest of the drag fills nothing.
    measurePainter.press!("move", { x: 210, y: 175 }, at(segments(true)), "grow");
    expect(fillOf(PAGE)!.count).toBe(0);
    measurePainter.press!("end", { x: 210, y: 175 }, at(segments(true)), "grow");
    expect(measurePainter.finish()).toBe("ignored");
    expect(markupsOf(editorStore.getState(), SHA)).toEqual([]);
    // A closed room fills again.
    measurePainter.escape();
    measurePainter.press!("start", { x: 200, y: 175 }, at(), "grow");
    expect(fillOf(PAGE)!.count).toBeGreaterThan(7000);
    expect(fillOf(PAGE)!.leaked).toBe(false);
  });

  it("a Length across the gap is a barrier", () => {
    editorStore.setState((s) => ({
      doc: {
        ...s.doc,
        markups: {
          [SHA]: [
            {
              id: "0190a8a0-0000-7000-8000-000000000001",
              pageId: PAGE,
              createdAt: "2026-11-01T00:00:00Z",
              style: { color: "#ff0000", width: 1, fontSize: 10 },
              type: "length",
              points: [
                { x: 170, y: 100 },
                { x: 230, y: 100 },
              ],
            },
          ],
        },
      },
    }));
    measurePainter.press!("start", { x: 200, y: 175 }, at(segments(true)), "grow");
    runFrames(300);
    expect(fillOf(PAGE)!.leaked).toBe(false);
  });

  it("Esc discards it; another tool discards it; no linework yet: a note, no fill", () => {
    measurePainter.press!("start", { x: 200, y: 175 }, at(), "grow");
    runFrames(3);
    expect(measurePainter.escape()).toBe(true);
    expect(fillOf(PAGE)).toBeNull();
    expect(editorStore.getState().tools.drawing).toBeNull();
    measurePainter.press!("start", { x: 200, y: 175 }, at(), "grow");
    setTool("area");
    expect(fillOf(PAGE)).toBeNull();
    setTool("fill");
    measurePainter.press!("start", { x: 200, y: 175 }, at(null), "grow");
    expect(fillOf(PAGE)).toBeNull();
    expect(toasts()).toContain(FILL_NO_LINES);
    expect(markupsOf(editorStore.getState(), SHA)).toEqual([]);
  });

  it("review R1: a press outside the fill's view starts again when nothing is filled, otherwise says why", () => {
    const moved = (): PressContext => ({ ...at(), window: { x0: 50, y0: 50, x1: 450, y1: 350 } });
    // Outside the room: it leaks and is taken back, so nothing is filled.
    measurePainter.press!("start", { x: 350, y: 280 }, at(), "grow");
    measurePainter.press!("end", { x: 350, y: 280 }, at(), "grow");
    expect(fillOf(PAGE)!.count).toBe(0);
    // Nothing filled: a press beyond the first view starts a fill in the new one.
    measurePainter.press!("start", { x: 420, y: 320 }, moved(), "grow");
    expect(fillOf(PAGE)!.grid.x0).toBe(50);
    measurePainter.press!("end", { x: 420, y: 320 }, moved(), "grow");
    measurePainter.press!("start", { x: 200, y: 175 }, moved(), "grow");
    measurePainter.press!("end", { x: 200, y: 175 }, moved(), "grow");
    const count = fillOf(PAGE)!.count;
    expect(count).toBeGreaterThan(0);
    measurePainter.press!("start", { x: 20, y: 20 }, at(), "grow");
    expect(toasts()).toContain(FILL_OUTSIDE);
    expect(fillOf(PAGE)!.count).toBe(count);
  });

  it("Ctrl + drag erases a hole, Shift + drag paints, strokes undo one by one", () => {
    measurePainter.press!("start", { x: 200, y: 175 }, at(), "grow");
    runFrames(300);
    measurePainter.press!("end", { x: 200, y: 175 }, at(), "grow");
    const full = fillOf(PAGE)!.count;
    measurePainter.press!("start", { x: 200, y: 175 }, at(), "erase");
    measurePainter.press!("move", { x: 210, y: 175 }, at(), "erase");
    measurePainter.press!("end", { x: 210, y: 175 }, at(), "erase");
    expect(fillOf(PAGE)!.count).toBeLessThan(full);
    expect(measurePainter.removeLastPoint()).toBe(true);
    expect(fillOf(PAGE)!.count).toBe(full);
    measurePainter.press!("start", { x: 200, y: 175 }, at(), "erase");
    measurePainter.press!("end", { x: 200, y: 175 }, at(), "erase");
    expect(measurePainter.finish()).toBe("done");
    const [m] = markupsOf(editorStore.getState(), SHA);
    expect(m.type === "area" && m.holes).toHaveLength(1);
  });
});

/** A canvas context that records nothing (jsdom has no canvas). */
function recorderCtx(): CanvasRenderingContext2D {
  return new Proxy({} as Record<string, unknown>, {
    get: (t, prop: string) => (prop in t ? t[prop] : prop === "measureText" ? (s: string) => ({ width: s.length * 6 }) : () => undefined),
    set: (t, prop: string, v) => ((t[prop] = v), true),
  }) as unknown as CanvasRenderingContext2D;
}

describe("Dynamic fill stops only at the walls picked with Alt+click (founder 2026-12-10)", () => {
  const WALL = "#a3a3a3/0.24";
  const GRID = "#c3c3c3/0.24";
  /** The room's four walls (style 0) and a ceiling-grid line across it at y = 175 (style 1). */
  function styled(): PressContext["segments"] {
    const coords = [100, 100, 300, 100, 300, 100, 300, 250, 300, 250, 100, 250, 100, 250, 100, 100, 100, 175, 300, 175];
    return { coords, count: 5, styles: [0, 0, 0, 0, 1], styleKeys: [WALL, GRID] };
  }
  const fill = (point = { x: 200, y: 140 }) => {
    measurePainter.press!("start", point, at(styled()), "grow");
    runFrames(400);
    measurePainter.press!("end", point, at(styled()), "grow");
    return fillAreaUser(PAGE)!;
  };

  it("every line stops the fill at first (with a tip once); Alt+click a wall and the grid no longer does", () => {
    const half = fill();
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(200 * 80);
    expect(toasts().filter((t) => t === FILL_WALLS_TIP)).toHaveLength(1);
    // Alt+click the left wall: only lines drawn like it stop the fill; the fill in progress is dropped.
    measurePainter.press!("start", { x: 101, y: 200 }, at(styled()), "pick");
    expect(wallsOf(SHA)).toEqual([WALL]);
    expect(fillOf(PAGE)).toBeNull();
    expect(toasts().some((t) => t.startsWith("Fill now stops only at lines drawn like this one (4 on this page)"))).toBe(true);
    const whole = fill();
    expect(whole).toBeGreaterThan(200 * 140);
    expect(fillOf(PAGE)!.leaked).toBe(false);
  });

  it("remembers each drawing's walls on this computer", () => {
    const stored = new Map<string, string>();
    const storage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v), removeItem: (k: string) => void stored.delete(k) };
    const had = "localStorage" in globalThis;
    const previous = (globalThis as { localStorage?: unknown }).localStorage;
    Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true, writable: true });
    try {
      measurePainter.press!("start", { x: 101, y: 200 }, at(styled()), "pick");
      expect(JSON.parse(stored.get("plan-markup.fill-walls")!)).toEqual([[SHA, [WALL]]]);
    } finally {
      if (had) Object.defineProperty(globalThis, "localStorage", { value: previous, configurable: true, writable: true });
      else delete (globalThis as { localStorage?: unknown }).localStorage;
    }
  });

  it("Alt+click the same kind again or empty paper: every line again; empty paper with none picked says where to click", () => {
    measurePainter.press!("start", { x: 200, y: 140 }, at(styled()), "pick");
    expect(toasts()).toContain(FILL_WALLS_MISS);
    measurePainter.press!("start", { x: 300, y: 200 }, at(styled()), "pick");
    expect(wallsOf(SHA)).toEqual([WALL]);
    measurePainter.press!("start", { x: 300, y: 200 }, at(styled()), "pick");
    expect(wallsOf(SHA)).toEqual([]);
    expect(toasts()).toContain(FILL_WALLS_ALL);
    measurePainter.press!("start", { x: 200, y: 176 }, at(styled()), "pick");
    expect(wallsOf(SHA)).toEqual([GRID]);
    measurePainter.press!("start", { x: 50, y: 50 }, at(styled()), "pick");
    expect(wallsOf(SHA)).toEqual([]);
  });

  it("a page with no line drawn like the walls picked: every line stops the fill there, and it says so", () => {
    measurePainter.press!("start", { x: 101, y: 200 }, at(styled()), "pick");
    const other: PressContext["segments"] = { ...styled()!, styleKeys: ["#000000/0.5", GRID] };
    measurePainter.press!("start", { x: 200, y: 140 }, at(other), "grow");
    runFrames(400);
    expect(toasts()).toContain(FILL_WALLS_NONE_HERE);
    expect(fillAreaUser(PAGE)!).toBeLessThan(200 * 80);
  });

  it("the picked walls flash on the page for a moment", () => {
    measurePainter.press!("start", { x: 101, y: 200 }, at(styled()), "pick");
    const strokes: number[] = [];
    const ctx = recorderCtx();
    (ctx as unknown as { stroke: () => void }).stroke = () => strokes.push(1);
    measurePainter.paintActive(ctx, view, null);
    expect(strokes).toHaveLength(1);
    clock += 2000;
    strokes.length = 0;
    measurePainter.paintActive(ctx, view, null);
    expect(strokes).toHaveLength(0);
  });
});

