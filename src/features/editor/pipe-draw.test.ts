// @vitest-environment jsdom
// The Sprinkler panel's Pipe: the Line tool's line is a pipe with heads along it, and the two act as one.
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { toastStore } from "@/components/ui/toast-store";
import { factorForRatio, type Calibration } from "@/core/calibration/calibration";
import { headCentre, isHead, refineHeadEdits } from "@/core/sprinkler/heads";
import { headsOnPipe, isPipe, type PipeMarkup } from "@/core/sprinkler/pipes";
import { newZone } from "@/core/sprinkler/zone";
import { pickTool, setTool, viewerStore } from "@/features/viewer";

import { editorStore, gestureMarkups, markupsOf, resetEditor, setDocMarkups, setPreview, setSelection } from "./editor-store";
import { headDimensionsOf, headDimensionsStore, resetHeadDimensions, setHeadDimensionsOn } from "./head-dimensions";
import { connectionMarkupsOf } from "./connections";
import { armGuideDraw, endGuideDraw, guideDrawStore } from "./guide-draw";
import { JOIN_HEAD, armHeadPlace, endHeadPlace, headHazardStore, placeHeadAt } from "./head-place";
import { installMeasureTools, measurePainter } from "./measure-tool";
import { scaleOfPage } from "./page-scale";
import { ADD_PIPE, CALIBRATE_FOR_PIPES, CHANGE_PIPE, PIPE_SETTINGS_KEY, armPipeDraw, choosePipeJoin, endPipeDraw, pipeAt, pipeDrawStore, rememberedPipeSettings, setPipeSettings } from "./pipe-draw";
import { selectionKey } from "./select-tool";
import { setSprinklerWay, sprinklerWayStore } from "./sprinkler-way";
import { activeUndoLabels, clearUndo, executeOp, redoActive, undoActive } from "./undo-store";

const SHA = "f".repeat(64);
const PAGE = `${SHA}:0`;
const k100 = factorForRatio(100);
const CAL: Calibration = { xFactor: k100, yFactor: k100, unit: "mm", precision: "0", source: "ratio", ratio: 100 };
const AT = { documentId: SHA, pageIndex: 0, tolerance: 0.5 };
const pt = (mm: number) => mm / k100;

let uninstall: () => void;
const all = () => markupsOf(editorStore.getState(), SHA);
const pipes = () => all().filter(isPipe);
const heads = () => all().filter(isHead);
const xs = () => heads().map((h) => Math.round((headCentre(h).x - 100) * k100)).sort((a, b) => a - b);
/** A pipe `length` mm long from (100, `y`) pt to the right. */
const draw = (length: number, y = 200) => {
  measurePainter.place({ x: 100, y }, AT);
  return measurePainter.place({ x: 100 + pt(length), y }, AT);
};

beforeEach(() => {
  // Heads along the pipe, unless a test is about another way.
  sprinklerWayStore.setState({ way: "exposed", open: true });
  headHazardStore.setState({ hazard: "OH1" });
  viewerStore.setState({ tabId: "t1", documentId: SHA, openSeq: 1, pageIndex: 0, pages: [{ width: 842, height: 595, rotate: 0 }], calibrations: { [PAGE]: CAL } });
  setDocMarkups(SHA, []);
  uninstall = installMeasureTools();
  toastStore.setState({ visible: [], queue: [] });
});
afterEach(() => {
  uninstall();
  endPipeDraw();
  endGuideDraw();
  endHeadPlace();
  setPipeSettings({ spacing: null, first: 0, join: "flexi", reach: 1500 });
  sprinklerWayStore.setState({ way: null, open: false });
  setTool("select");
  resetHeadDimensions();
  resetEditor();
  clearUndo();
  viewerStore.setState({ tabId: null, documentId: null, calibrations: {} });
});

describe("Pipe", () => {
  it("two clicks add a pipe with heads at the class's maximum spacing, in one undo step; it stays armed", () => {
    armPipeDraw();
    expect(draw(13000)).toBe("done");
    expect(pipes()).toHaveLength(1);
    expect(xs()).toEqual([0, 4000, 8000, 12000]);
    expect(activeUndoLabels(editorStore.getState(), "t1").undo).toBe(ADD_PIPE);
    draw(4000, 300);
    expect(pipes()).toHaveLength(2);
    undoActive();
    undoActive();
    expect(all()).toEqual([]);
    redoActive();
    expect(all()).toHaveLength(5);
  });

  it("follows the spacing and first head set in the panel, else the hazard class; they are remembered", () => {
    headHazardStore.setState({ hazard: "ELH" });
    armPipeDraw();
    draw(10000);
    expect(xs()).toEqual([0, 4600, 9200]);
    undoActive();
    setPipeSettings({ spacing: 3000, first: 1000 });
    draw(10000);
    expect(xs()).toEqual([1000, 4000, 7000, 10000]);
    expect(pipes()[0].pipe.spacing).toBe(3000);
    expect(rememberedPipeSettings()).toEqual({ spacing: 3000, first: 1000, join: "flexi", reach: 1500 });
    window.localStorage.setItem(PIPE_SETTINGS_KEY, '{"spacing":"x","first":-4}');
    expect(rememberedPipeSettings()).toEqual({ spacing: null, first: 0, join: "flexi", reach: 1500 });
  });

  it("in a zone its heads take the zone's class and join it", () => {
    const zone = newZone({ id: "00000000-0000-7000-8000-0000000000f1", pageId: PAGE, createdAt: "2026-12-23T00:00:00.000Z", outer: [{ x: 90, y: 100 }, { x: 800, y: 100 }, { x: 800, y: 400 }, { x: 90, y: 400 }], holes: [] }, [], CAL);
    setDocMarkups(SHA, [zone]);
    armPipeDraw();
    draw(9200);
    expect(xs()).toEqual([0, 4600, 9200]); // ELH, the new zone's class
    expect(heads().every((h) => h.head.zoneId === zone.id)).toBe(true);
  });

  it("picking the Line tool again draws lines; so do head lines and any other tool end it", () => {
    armPipeDraw();
    pickTool("line");
    draw(8000);
    expect(pipes()).toHaveLength(0);
    expect(all()).toHaveLength(1);
    armPipeDraw();
    armGuideDraw();
    expect(pipeDrawStore.getState().on).toBe(false);
    armPipeDraw();
    expect(guideDrawStore.getState().on).toBe(false);
    setTool("select");
    expect(pipeDrawStore.getState().on).toBe(false);
  });

  it("asks for a calibration on a page without one, and starts nothing", () => {
    viewerStore.setState({ calibrations: {} });
    armPipeDraw();
    expect(measurePainter.place({ x: 100, y: 200 }, AT)).toBe("ignored");
    expect(toastStore.getState().visible[0]?.title).toBe(CALIBRATE_FOR_PIPES);
    expect(pipeAt({ x: 0, y: 0 }, { x: 9, y: 0 }, SHA, 0)).toBeNull();
    expect(all()).toEqual([]);
  });
});

describe("a pipe and its heads", () => {
  beforeEach(() => {
    armPipeDraw();
    draw(8000);
    setTool("select");
    setSelection([pipes()[0].id]);
  });
  const context = { documentId: SHA, pageIndex: 0 };

  it("nudged: the heads go too; deleted: they go too, and Undo brings all back", () => {
    selectionKey({ kind: "nudge", dx: 0, dy: 10 }, context);
    expect(gestureMarkups(editorStore.getState(), SHA, all()).filter(isHead).every((h) => Math.abs(headCentre(h).y - 210) < 1e-6)).toBe(true);
    selectionKey({ kind: "nudge-end" }, context);
    expect(headsOnPipe(pipes()[0], all(), scaleOfPage(PAGE)!)).toHaveLength(3);
    selectionKey({ kind: "delete" }, context);
    expect(all()).toEqual([]);
    undoActive();
    expect(all()).toHaveLength(4);
  });

  it("copied and pasted: the row comes with it, on the new pipe", () => {
    selectionKey({ kind: "copy" }, context);
    selectionKey({ kind: "paste", at: { x: 300, y: 400 }, inPlace: false }, context);
    expect(pipes()).toHaveLength(2);
    expect(heads()).toHaveLength(6);
    expect(headsOnPipe(pipes()[1], all(), scaleOfPage(PAGE)!)).toHaveLength(3);
  });

  it("a locked pipe is not deleted, nor are its heads", () => {
    selectionKey({ kind: "lock", locked: true }, context);
    selectionKey({ kind: "delete" }, context);
    expect(all()).toHaveLength(4);
  });

  it("an end pulled out through an edit brings heads up in the same undo step", () => {
    const p = pipes()[0];
    const longer: PipeMarkup = { ...p, points: [p.points[0], { x: 100 + pt(16000), y: 200 }] };
    executeOp({ kind: "markups.update", documentId: SHA, before: [p], after: [longer] }, "Move vertex");
    expect(xs()).toEqual([0, 4000, 8000, 12000, 16000]);
    undoActive();
    expect(xs()).toEqual([0, 4000, 8000]);
  });

  it("a preview that removes heads hides them", () => {
    const [h] = heads();
    setPreview({ documentId: SHA, changed: {}, added: [], removed: [h.id] });
    expect(gestureMarkups(editorStore.getState(), SHA, all()).some((m) => m.id === h.id)).toBe(false);
    setPreview(null);
  });

  it("the Head tool near a pipe puts the head on it", () => {
    armHeadPlace();
    measurePainter.place({ x: 100 + pt(2000), y: 200 + pt(100) }, AT);
    expect(headsOnPipe(pipes()[0], all(), scaleOfPage(PAGE)!)).toHaveLength(4);
  });
});

describe("dimensions while laying out by hand", () => {
  const dims = () => headDimensionsOf(all(), () => ({ calibration: CAL, userUnit: 1 }));

  it("come on with the Pipe tool and show the gaps, red when over the maximum", () => {
    armPipeDraw();
    draw(8000);
    expect(headDimensionsStore.getState().on).toBe(true);
    expect(dims()).toHaveLength(2);
    setPipeSettings({ spacing: 5000 });
    draw(10000, 200 + pt(3000));
    const colours = dims().map((d) => d.style.color);
    expect(colours.filter((c) => c === "#c8243a").length).toBeGreaterThanOrEqual(2);
  });

  it("stay off when the designer switched them off", () => {
    setHeadDimensionsOn(false);
    armPipeDraw();
    draw(8000);
    expect(dims()).toEqual([]);
  });
});

describe("Pipe that connects heads", () => {
  const joins = () => connectionMarkupsOf(all(), scaleOfPage);
  const place = (mmX: number, mmY: number) => placeHeadAt({ x: 100 + pt(mmX), y: 200 + pt(mmY) }, SHA, 0);

  it("joins the heads already there and adds none; undo takes the pipe and its hoses", () => {
    [1000, 4000, 7000].forEach((x) => place(x, 1000));
    place(9000, 2500);
    setSprinklerWay("auto");
    armPipeDraw();
    expect(draw(12000)).toBe("done");
    expect(heads()).toHaveLength(4);
    expect(pipes()[0].pipe.connect).toEqual({ kind: "flexi", reach: 1500 });
    expect(joins().map((m) => m.type)).toEqual(["polyline", "polyline", "polyline"]);
    undoActive();
    expect(joins()).toEqual([]);
  });

  it("choosing another kind or distance changes the selected pipes in one step, and the next ones", () => {
    place(1000, 1000);
    place(4000, 2500);
    setSprinklerWay("auto");
    armPipeDraw();
    draw(12000);
    setTool("select");
    setSelection([pipes()[0].id]);
    choosePipeJoin({ join: "branch" }, SHA);
    expect(activeUndoLabels(editorStore.getState(), "t1").undo).toBe(CHANGE_PIPE);
    expect(joins().map((m) => m.type)).toEqual(["line"]);
    choosePipeJoin({ reach: 3000 }, SHA);
    expect(joins()).toHaveLength(2);
    undoActive();
    expect(joins()).toHaveLength(1);
    expect(rememberedPipeSettings()).toMatchObject({ join: "branch", reach: 3000 });
    // What was chosen before the four ways (founder 2026-12-30) is kept.
    localStorage.setItem(PIPE_SETTINGS_KEY, JSON.stringify({ heads: "branch", reach: 900 }));
    expect(rememberedPipeSettings()).toMatchObject({ join: "branch", reach: 900 });
    localStorage.setItem(PIPE_SETTINGS_KEY, JSON.stringify({ heads: "along" }));
    expect(rememberedPipeSettings().join).toBe("flexi");
  });

  it("a head dragged out of reach comes off, and joins again when it is back", () => {
    place(1000, 1000);
    setSprinklerWay("auto");
    setPipeSettings({ join: "branch" });
    armPipeDraw();
    draw(12000);
    const h = heads()[0];
    const away = { ...h, points: h.points.map((p) => ({ x: p.x, y: p.y + pt(1500) })) } as typeof h;
    expect(joins()).toHaveLength(1);
    executeOp({ kind: "markups.update", documentId: SHA, before: [h], after: [away] }, "Move");
    expect(joins()).toHaveLength(0);
    undoActive();
    expect(joins()).toHaveLength(1);
  });
});

describe("The four ways to design (founder 2026-12-30)", () => {
  const joins = () => connectionMarkupsOf(all(), scaleOfPage);
  const at = (mmX: number, mmY: number) => ({ x: 100 + pt(mmX), y: 200 + pt(mmY) });

  it("Heads on exposed pipe: the heads are the crossed ones, those that come up on a longer pipe too", () => {
    armPipeDraw();
    draw(8000);
    expect(heads().map((h) => h.head.exposed)).toEqual([true, true, true]);
    const p = pipes()[0];
    executeOp({ kind: "markups.update", documentId: SHA, before: [p], after: [{ ...p, points: [p.points[0], at(12000, 0)] }] }, "Move");
    expect(heads().map((h) => h.head.exposed)).toEqual([true, true, true, true]);
    setSprinklerWay("heads");
    placeHeadAt(at(3000, 3000), SHA, 0);
    expect(heads().at(-1)!.head.exposed).toBeUndefined();
  });

  it("Heads + flexi pipe: the pipe takes no head by itself; each joins as it is added, or by a click on it", () => {
    setSprinklerWay("heads");
    placeHeadAt(at(1000, 1000), SHA, 0);
    setSprinklerWay("flexi");
    armPipeDraw();
    draw(12000);
    expect(pipes()[0].pipe.connect).toEqual({ kind: "flexi", reach: 1500, each: true });
    expect(joins()).toEqual([]);

    placeHeadAt(at(5000, 1000), SHA, 0);
    expect(joins()).toHaveLength(1);
    placeHeadAt(at(9000, 1000), SHA, 0);
    expect(joins()).toHaveLength(2);

    // The one that was there: a click joins it, one undo step; a click on a joined one selects it.
    placeHeadAt(at(1000, 1000), SHA, 0);
    expect(heads()).toHaveLength(3);
    expect(joins()).toHaveLength(3);
    expect(activeUndoLabels(editorStore.getState(), "t1").undo).toBe(JOIN_HEAD);
    placeHeadAt(at(1000, 1000), SHA, 0);
    expect(joins()).toHaveLength(3);
    expect(editorStore.getState().selection.ids).toEqual([heads()[0].id]);
    undoActive();
    expect(joins()).toHaveLength(2);

    // Out of the pipe's reach there is nothing to join.
    setSprinklerWay("heads");
    placeHeadAt(at(5000, 4000), SHA, 0);
    setSprinklerWay("flexi");
    placeHeadAt(at(5000, 4000), SHA, 0);
    expect(joins()).toHaveLength(2);
    expect(heads().at(-1)!.head.flexi).toBeUndefined();
  });

  it("Heads + flexi pipe: another distance keeps the pipe one that takes its heads one by one", () => {
    setSprinklerWay("flexi");
    armPipeDraw();
    draw(12000);
    placeHeadAt(at(5000, 2000), SHA, 0);
    expect(joins()).toEqual([]);
    setSelection([pipes()[0].id]);
    choosePipeJoin({ reach: 2500 }, SHA);
    expect(pipes()[0].pipe.connect).toEqual({ kind: "flexi", reach: 2500, each: true });
    expect(joins()).toHaveLength(1);
  });

  it("a head moved by hand stays what it is", () => {
    armPipeDraw();
    draw(4000);
    const h = heads()[0];
    const engines = { ...h, head: { kind: "row" as const, exposed: true as const, flexi: true as const } };
    const moved = { ...engines, points: engines.points.map((p) => ({ x: p.x + 1, y: p.y })) } as typeof h;
    const op = refineHeadEdits({ kind: "markups.update", documentId: SHA, before: [engines], after: [moved] }, all());
    expect(op.kind === "markups.update" && op.after[0].head).toMatchObject({ kind: "manual", exposed: true, flexi: true });
  });
});
