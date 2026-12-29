// @vitest-environment jsdom
// Rectangle room (founder 2026-12-30): a room by two opposite corners, and its heads' distances to its walls.
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { factorForRatio, type Calibration } from "@/core/calibration/calibration";
import type { DimensionMarkup } from "@/core/schema/markup";
import { BAD_DIMENSION_STYLE, HEAD_DIMENSION_STYLE } from "@/core/sprinkler/dimensions";
import { isHead } from "@/core/sprinkler/heads";
import { NO_USE, isZone } from "@/core/sprinkler/zone";
import { setTool, viewerStore } from "@/features/viewer";

import { editorStore, markupsOf, resetEditor, setDocMarkups } from "./editor-store";
import { headDimensionsOf, headDimensionsStore, resetHeadDimensions, setHeadDimensionsOn } from "./head-dimensions";
import { chooseHeadHazard, headHazardStore, placeHeadAt } from "./head-place";
import { installMeasureTools, measurePainter } from "./measure-tool";
import { ADD_ZONE, armZoneDraw, zoneDrawStore } from "./zone-draw";
import { activeUndoLabels, clearUndo, undoActive } from "./undo-store";

const SHA = "e".repeat(64);
const PAGE = `${SHA}:0`;
const k = factorForRatio(100);
const CAL: Calibration = { xFactor: k, yFactor: k, unit: "mm", precision: "0", source: "ratio", ratio: 100 };
const pt = (x: number, y: number) => ({ x: x / k, y: y / k });
const AT = { documentId: SHA, pageIndex: 0, tolerance: 0.5 };
const click = (x: number, y: number) => measurePainter.place(pt(x, y), AT);
const all = () => markupsOf(editorStore.getState(), SHA);
const zones = () => all().filter(isZone);
const mm = (d: DimensionMarkup) => Math.round(Math.hypot(d.points[1].x - d.points[0].x, d.points[1].y - d.points[0].y) * k);
const figures = () => headDimensionsOf(all()).map(mm).sort((a, b) => a - b);

let uninstall: () => void;

beforeEach(() => {
  window.localStorage.clear();
  resetHeadDimensions();
  headHazardStore.setState({ hazard: "OH1", chosen: false });
  viewerStore.setState({ tabId: "t1", documentId: SHA, openSeq: 1, pageIndex: 0, pages: [{ width: 842, height: 595, rotate: 0 }], calibrations: { [PAGE]: CAL } });
  setDocMarkups(SHA, []);
  uninstall = installMeasureTools();
  setTool("select");
});
afterEach(() => {
  uninstall();
  setTool("select");
  resetHeadDimensions();
  resetEditor();
  clearUndo();
  viewerStore.setState({ tabId: null, documentId: null, calibrations: {} });
});

describe("Rectangle room", () => {
  it("two opposite corners make a room, whichever comes first; it stays armed for the next; one undo step each", () => {
    armZoneDraw("rectangle");
    expect(viewerStore.getState().tool).toBe("rectangle");
    expect(click(5000, 4000)).toBe("continue");
    expect(click(1000, 1000)).toBe("done");
    expect(editorStore.getState().tools.drawing).toBeNull();
    const [room] = zones();
    expect(all()).toHaveLength(1); // a room, no rectangle markup
    const xs = room.points.map((p) => Math.round(p.x * k));
    const ys = room.points.map((p) => Math.round(p.y * k));
    expect(room.points).toHaveLength(4);
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([1000, 5000, 1000, 4000]);
    expect(editorStore.getState().selection.ids).toEqual([room.id]);
    expect(activeUndoLabels(editorStore.getState(), "t1").undo).toBe(ADD_ZONE);
    expect(zoneDrawStore.getState().tool).toBe("rectangle");
    click(5200, 1000);
    click(9000, 4000);
    expect(zones().map((z) => z.zone.name)).toEqual(["Room 1", "Room 2"]);
    undoActive();
    expect(zones()).toHaveLength(1);
  });

  it("two corners with no width between them make no room; the Rectangle tool by itself still draws a rectangle", () => {
    armZoneDraw("rectangle");
    click(1000, 1000);
    expect(click(1000, 4000)).toBe("continue");
    expect(zones()).toHaveLength(0);
    measurePainter.escape();
    setTool("select");
    setTool("rectangle");
    click(1000, 1000);
    click(5000, 4000);
    expect(zones()).toHaveLength(0);
    expect(all().map((m) => m.type)).toEqual(["rectangle"]);
  });

  it("heads there already are measured to the room's walls, and so are those placed in it after", () => {
    placeHeadAt(pt(2500, 2200), SHA, 0);
    expect(figures()).toEqual([]);
    armZoneDraw("rectangle");
    click(1000, 1000);
    click(8000, 4000);
    expect(all().filter(isHead)[0].head.zoneId).toBe(zones()[0].id);
    expect(headDimensionsStore.getState().on).toBe(true);
    expect(figures()).toEqual([1200, 1500, 1800, 5500]);
    placeHeadAt(pt(6000, 2200), SHA, 0);
    expect(figures()).toEqual([1200, 1500, 1800, 2000, 3500]);
  });

  it("dimensions the designer switched off stay off", () => {
    placeHeadAt(pt(2500, 2200), SHA, 0);
    setHeadDimensionsOn(false);
    armZoneDraw("rectangle");
    click(1000, 1000);
    click(8000, 4000);
    expect(headDimensionsStore.getState().on).toBe(false);
  });

  it("a distance to the wall over the maximum is red until a head on the way covers it", () => {
    chooseHeadHazard("OH1", SHA); // at most 2 m to a wall, 4 m between heads
    armZoneDraw("rectangle");
    click(0, 0);
    click(8000, 4000);
    placeHeadAt(pt(2000, 2000), SHA, 0);
    const red = () =>
      headDimensionsOf(all())
        .filter((d) => d.style.color === BAD_DIMENSION_STYLE.color)
        .map(mm);
    expect(red()).toEqual([6000]);
    placeHeadAt(pt(6000, 2000), SHA, 0);
    expect(red()).toEqual([]);
    expect(headDimensionsOf(all()).every((d) => d.style.color === HEAD_DIMENSION_STYLE.color)).toBe(true);
    placeHeadAt(pt(2000, 900), SHA, 0); // 1.1 m from the row above it: under the minimum
    expect(red()).toEqual([1100]);
  });
});

describe("the class a room takes", () => {
  const room = () => {
    armZoneDraw("rectangle");
    click(1000, 1000);
    click(8000, 4000);
    return zones().at(-1)!.zone;
  };

  it("the mapping's default use until the designer chooses a class, then that class, its use not guessed", () => {
    expect(room()).toMatchObject({ use: "Office", hazard: "ELH" });
    setDocMarkups(SHA, []);
    chooseHeadHazard("OH2", SHA);
    expect(room()).toMatchObject({ use: NO_USE, hazard: "OH2" });
    setDocMarkups(SHA, []);
    chooseHeadHazard("ELH", SHA);
    expect(room()).toMatchObject({ use: "Office", hazard: "ELH" });
  });

  it("the class of the heads in it, when they agree, before the one chosen for new heads", () => {
    chooseHeadHazard("OH3", SHA);
    placeHeadAt(pt(2500, 2200), SHA, 0);
    chooseHeadHazard("ELH", SHA);
    placeHeadAt(pt(20000, 2200), SHA, 0); // outside the room
    expect(room().hazard).toBe("OH3");
    setDocMarkups(SHA, all().filter(isHead));
    placeHeadAt(pt(6000, 2200), SHA, 0);
    setDocMarkups(
      SHA,
      all()
        .filter(isHead)
        .map((h, i) => ({ ...h, head: { kind: h.head.kind, hazard: i === 0 ? ("OH3" as const) : ("ELH" as const) } })),
    );
    expect(room().hazard).toBe("ELH");
  });

  it("choosing another class with the room selected changes the room's (one undo step)", () => {
    room();
    chooseHeadHazard("OH1", SHA);
    expect(zones()[0].zone).toMatchObject({ use: NO_USE, hazard: "OH1" });
    undoActive();
    expect(zones()[0].zone).toMatchObject({ use: "Office", hazard: "ELH" });
  });
});
