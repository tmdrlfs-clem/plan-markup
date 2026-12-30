import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@/features/activity/actions", () => ({ recordActivity: vi.fn(async () => ({ ok: true, data: null })) }));
vi.mock("@/features/markup-set/actions", () => ({ ensureMarkupSet: vi.fn(), saveSetCalibrations: vi.fn(), applyMarkupOps: vi.fn(), loadMarkupSet: vi.fn(), hasMarkupsOnOtherVersion: vi.fn(), listMyMarkupSets: vi.fn(), loadMarkupSetPages: vi.fn() }));

import { factorForRatio, pageIdOf } from "@/core/calibration/calibration";
import type { ExportJob } from "@/core/export/from-app";
import { DEFAULT_MARKUP_STYLE, type Markup } from "@/core/schema/markup";
import { manualHead } from "@/core/sprinkler/heads";
import { pipeWithHeads } from "@/core/sprinkler/pipes";
import { wallDimension } from "@/core/sprinkler/wall-dimensions";
import { resetEditor, resetHeadDimensions, setDimensionKind, setDocLayers, setDocMarkups, setHeadDimensionsOn } from "@/features/editor";
import { viewerStore } from "@/features/viewer";

import { isFlattenShortcut } from "./export-dialog";
import { isPrintShortcut } from "./print-dialog";
import { NO_DRAWING, PRINT_BLOCKED, PRINT_FAILED, STAND_IN, exportBlocked, exportCount, exportName, runExport, runPrint, setExportAuthor, type ExportDeps, type PrintDeps } from "./run-export";

const SHA = "c".repeat(64);
const HIDDEN = "00000000-0000-7000-8000-00000000bbbb";
let n = 0;
const line = (page: number, extra: object = {}): Markup =>
  ({
    id: `00000000-0000-7000-8000-${String(++n).padStart(12, "0")}`,
    pageId: pageIdOf(SHA, page),
    createdAt: "2026-11-08T00:00:00Z",
    style: DEFAULT_MARKUP_STYLE,
    type: "line",
    points: [
      { x: 0, y: 0 },
      { x: 9, y: 9 },
    ],
    ...extra,
  }) as Markup;

function show(over: object = {}) {
  viewerStore.setState({
    file: new File([new Uint8Array([37, 80, 68, 70])], "A1721 Rev C.pdf", { type: "application/pdf" }),
    documentId: SHA,
    pageCount: 2,
    pageIndex: 0,
    pages: [
      { width: 842, height: 595, rotate: 0 },
      { width: 842, height: 595, rotate: 0, userUnit: 2 },
    ],
    status: "ready",
    standIn: false,
    calibrations: {},
    ...over,
  } as never);
}

afterEach(() => {
  resetHeadDimensions();
  resetEditor();
  viewerStore.setState({ file: null, documentId: null, pageCount: 0, pages: [], standIn: false, calibrations: {} } as never);
});

describe("Export editable PDF (Story 8.1)", () => {
  it("needs a drawing, and its own PDF (not blank stand-in pages)", () => {
    expect(exportBlocked()).toBe(NO_DRAWING);
    show({ standIn: true });
    expect(exportBlocked()).toBe(STAND_IN);
    show();
    expect(exportBlocked()).toBeNull();
    expect(exportName("A1721 Rev C.pdf")).toBe("A1721 Rev C.pdf");
    expect(exportName("plan.PDF")).toBe("plan.pdf");
    expect(exportName("A1721 Rev C.pdf", "flattened")).toBe("A1721 Rev C (flattened).pdf");
  });

  it("writes the chosen pages' markups (hidden layers only when chosen) and saves under the drawing's name", async () => {
    show();
    setExportAuthor("Kim Lee");
    setDocLayers(SHA, [{ id: HIDDEN, name: "Old", hidden: true }]);
    const a = line(0);
    const hidden = line(0, { layerId: HIDDEN });
    const b = line(1);
    setDocMarkups(SHA, [a, hidden, b]);
    expect(exportCount({ pages: [0, 1], includeHidden: false })).toBe(2);
    expect(exportCount({ pages: [0, 1], includeHidden: true })).toBe(3);

    const write = vi.fn<ExportDeps["write"]>(async () => ({ bytes: new Uint8Array([1]), annotations: 1, flattened: 0, pages: 1 }));
    const save = vi.fn<ExportDeps["save"]>();
    const record = vi.fn<NonNullable<ExportDeps["record"]>>();
    const out = await runExport({ pages: [1], includeHidden: false }, { decode: async () => null, write, save, record });
    expect(record).toHaveBeenCalledWith({ name: "markup.exported", kind: "editable", pageCount: 1, markupCount: 1 });
    // Story 9.12: the advisory notice is off unless chosen, and passed to the writer when it is.
    expect(write.mock.calls[0][4]).toBe(false);
    await runExport({ pages: [1], includeHidden: false, notice: true }, { decode: async () => null, write, save });
    expect(write.mock.calls[1][4]).toBe(true);
    expect(out).toEqual({ ok: true, name: "A1721 Rev C.pdf", annotations: 1, flattened: 0, pages: 1 });
    expect(write.mock.calls[0][3]).toBe(false);
    const [bytes, job] = write.mock.calls[0];
    expect([...bytes]).toEqual([37, 80, 68, 70]);
    expect(job.pages).toHaveLength(1);
    expect(job.pages[0]).toMatchObject({ pageIndex: 1, model: { markups: [{ id: b.id, author: "Kim Lee", width: 0.5 }] } });
    expect(save).toHaveBeenCalledWith("A1721 Rev C.pdf", new Uint8Array([1]));
  });

  it("says why when the PDF cannot be written", async () => {
    show();
    setDocMarkups(SHA, [line(0)]);
    const save = vi.fn<ExportDeps["save"]>();
    const record = vi.fn<NonNullable<ExportDeps["record"]>>();
    const out = await runExport({ pages: [0], includeHidden: false }, { decode: async () => null, write: async () => null, save, record });
    expect(record).not.toHaveBeenCalled();
    expect(out).toEqual({ ok: false, reason: "The PDF could not be written." });
    expect(save).not.toHaveBeenCalled();
  });

  it("Story 8.2: flattened writes the markups into the pages, a new file name", async () => {
    show();
    setDocMarkups(SHA, [line(0)]);
    const write = vi.fn<ExportDeps["write"]>(async () => ({ bytes: new Uint8Array([2]), annotations: 0, flattened: 1, pages: 1 }));
    const save = vi.fn<ExportDeps["save"]>();
    const out = await runExport({ kind: "flattened", pages: [0], includeHidden: false }, { decode: async () => null, write, save });
    expect(out).toEqual({ ok: true, name: "A1721 Rev C (flattened).pdf", annotations: 0, flattened: 1, pages: 1 });
    expect(write.mock.calls[0][3]).toBe(true);
    expect(save).toHaveBeenCalledWith("A1721 Rev C (flattened).pdf", new Uint8Array([2]));
    expect(isFlattenShortcut({ key: "M", ctrlKey: true, metaKey: false, shiftKey: true, altKey: false })).toBe(true);
    expect(isFlattenShortcut({ key: "m", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false })).toBe(false);
  });
});

describe("Print (Story 8.3)", () => {
  it("prints the chosen pages with their markups, hidden layers shown when chosen", async () => {
    show();
    setDocLayers(SHA, [{ id: HIDDEN, name: "Old", hidden: true }]);
    setDocMarkups(SHA, [line(0), line(0, { layerId: HIDDEN })]);
    const build = vi.fn<PrintDeps["build"]>(async () => ({ bytes: new Uint8Array([3]), sheets: 1, clipped: 0 }));
    const print = vi.fn<PrintDeps["print"]>(async () => true);
    const record = vi.fn<NonNullable<PrintDeps["record"]>>();
    const out = await runPrint({ pages: [0], includeHidden: true, markups: true, paper: "A3", scale: "actual" }, { decode: async () => null, build, print, record });
    expect(record).toHaveBeenCalledWith({ name: "drawing.printed", kind: "with_markups", pageCount: 1, markupCount: 2 });
    expect(out).toEqual({ ok: true, sheets: 1, clipped: 0 });
    const [, job, , options] = build.mock.calls[0];
    expect(options).toEqual({ pages: [0], paper: "A3", scale: "actual" });
    expect(job!.pages[0].model.markups).toHaveLength(2);
    expect(job!.layers.every((l) => l.visible)).toBe(true);
    expect(job!.pages[0].model.layers.every((l) => l.visible)).toBe(true);
    expect(print).toHaveBeenCalledWith(new Uint8Array([3]));
  });

  it("prints without markups, and says why when it cannot", async () => {
    show();
    setDocMarkups(SHA, [line(0)]);
    const build = vi.fn<PrintDeps["build"]>(async () => ({ bytes: new Uint8Array([4]), sheets: 2, clipped: 1 }));
    const record = vi.fn<NonNullable<PrintDeps["record"]>>();
    expect(await runPrint({ pages: [0, 1], includeHidden: false, markups: false, paper: "same", scale: "fit" }, { decode: async () => null, build, print: async () => true, record })).toEqual({ ok: true, sheets: 2, clipped: 1 });
    expect(record).toHaveBeenCalledWith({ name: "drawing.printed", kind: "without_markups", pageCount: 2, markupCount: 0 });
    expect(build.mock.calls[0][1]).toBeNull();
    const choice = { pages: [0], includeHidden: false, markups: true, paper: "same", scale: "fit" } as const;
    expect(await runPrint(choice, { decode: async () => null, build: async () => null, print: async () => true })).toEqual({ ok: false, reason: PRINT_FAILED });
    expect(await runPrint(choice, { decode: async () => null, build, print: async () => false, record })).toEqual({ ok: false, reason: PRINT_BLOCKED });
    expect(record).toHaveBeenCalledTimes(1);
    show({ standIn: true });
    expect(await runPrint(choice, { decode: async () => null, build, print: async () => true })).toEqual({ ok: false, reason: STAND_IN });
    expect(isPrintShortcut({ key: "p", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false })).toBe(true);
    expect(isPrintShortcut({ key: "P", ctrlKey: true, metaKey: false, shiftKey: true, altKey: false })).toBe(false);
  });
});

// Founder 2026-12-23: what joins heads to a pipe is not stored, so the export makes it.
describe("a pipe that connects heads", () => {
  it("is written with its hoses; a wall distance over the maximum in red; not those of a hidden layer", async () => {
    const k = factorForRatio(100);
    const scale = { x: k, y: k };
    const page = pageIdOf(SHA, 0);
    show({ calibrations: { [page]: { xFactor: k, yFactor: k, unit: "mm", precision: "0", source: "ratio", ratio: 100 } } });
    const at = "2026-12-23T00:00:00.000Z";
    const id = () => `00000000-0000-7000-8000-${String(++n).padStart(12, "0")}`;
    const heads = [1000, 4000].map((x) => manualHead({ x, y: 1000 }, page, null, "OH", scale, id(), at));
    const pipe = (layerId?: string) => pipeWithHeads({ x: 0, y: 0 }, { x: 5000 / k, y: 0 }, page, { spacing: 4000, first: 0, connect: { kind: "flexi", reach: 1500 } }, "OH", scale, at, [], id).map((m) => (layerId ? { ...m, layerId } : m));
    const wall = wallDimension({ x: 1000, y: 1000 }, { x: 1000, y: 4000 }, page, scale, at, id());
    const jobs: ExportJob[] = [];
    const write: ExportDeps["write"] = async (_, job) => {
      jobs.push(job);
      return { bytes: new Uint8Array(), annotations: 0, flattened: 0, pages: 1 };
    };
    const deps: ExportDeps = { decode: async () => null, write, save: () => undefined };
    const subjects = (job: ExportJob) => job.pages[0].model.markups.map((m) => m.subject);
    setDocMarkups(SHA, [...pipe(), ...heads, wall]);
    expect((await runExport({ pages: [0], includeHidden: true }, deps)).ok).toBe(true);
    expect(subjects(jobs[0]).filter((s) => s === "Flexi hose")).toHaveLength(2);
    // #c8243a, each part of 255.
    expect((jobs[0].pages[0].model.markups.find((m) => m.subject === "Wall distance") as { color?: number[] }).color?.map((v) => Math.round(v * 255))).toEqual([0xc8, 0x24, 0x3a]);
    setDocLayers(SHA, [{ id: HIDDEN, name: "Pipes", hidden: true }]);
    setDocMarkups(SHA, [...pipe(HIDDEN), ...heads]);
    await runExport({ pages: [0], includeHidden: false }, deps);
    expect(subjects(jobs[1])).not.toContain("Flexi hose");
    await runExport({ pages: [0], includeHidden: true }, deps);
    expect(subjects(jobs[2]).filter((s) => s === "Flexi hose")).toHaveLength(2);
  });
});

// Founder 2026-12-23: the print shows the site dimensions as the screen does.
describe("site dimensions", () => {
  it("are written as shown: sized for A3, in millimetres without the unit; not those switched off", async () => {
    const k = factorForRatio(100);
    const scale = { x: k, y: k };
    const page = pageIdOf(SHA, 0);
    // An A1 sheet: twice the length of A3.
    show({ pages: [{ width: 2383.94, height: 1683.78, rotate: 0 }], pageCount: 1, calibrations: { [page]: { xFactor: k, yFactor: k, unit: "m", precision: "0.00", source: "ratio", ratio: 100 } } });
    const at = "2026-12-23T00:00:00.000Z";
    const id = () => `00000000-0000-7000-8000-${String(++n).padStart(12, "0")}`;
    const [a, b] = [1000, 4600].map((x) => manualHead({ x, y: 1000 }, page, null, "OH", scale, id(), at));
    const wall = wallDimension({ x: 1000, y: 1000 }, { x: 0, y: 1000 }, page, scale, at, id());
    const jobs: ExportJob[] = [];
    const write: ExportDeps["write"] = async (_, job) => {
      jobs.push(job);
      return { bytes: new Uint8Array(), annotations: 0, flattened: 0, pages: 1 };
    };
    const written = async (markups: Markup[]) => {
      setDocMarkups(SHA, markups);
      await runExport({ pages: [0], includeHidden: true }, { decode: async () => null, write, save: () => undefined });
      return jobs
        .at(-1)!
        .pages[0].model.markups.filter((m) => m.type === "dimension")
        .map((m) => [m.valueText, Math.round(m.labelSize!)]);
    };
    // A wall distance is there until the dimensions are switched off; the worked-out ones once they are on.
    expect(await written([a, b, wall])).toEqual([["1000", 10]]);
    setHeadDimensionsOn(true);
    expect(await written([a, b, wall])).toEqual([["1000", 10], ["3600", 10]]);
    setDimensionKind("walls", false);
    expect(await written([a, b, wall])).toEqual([["3600", 10]]);
    setDimensionKind("walls", true);
    expect(await written([{ ...a, dimensionsOff: [`h|${[a.id, b.id].sort().join("|")}`] } as Markup, b, { ...wall, off: true } as Markup])).toEqual([]);
    // Founder 2026-12-30: figures the designer moved are written where they were put; the arrows as small as on screen.
    const key = `h|${[a.id, b.id].sort().join("|")}`;
    const [first, second] = [a, b].sort((x, y) => (x.id < y.id ? -1 : 1));
    await written([{ ...first, dimensionsMoved: { [key]: { x: 0, y: 25 } } } as Markup, second, { ...wall, captionOffset: { x: 0, y: -40 } } as Markup]);
    const sent = jobs.at(-1)!.pages[0].model.markups.filter((m) => m.type === "dimension");
    expect(sent.map((m) => m.labelOffset?.map(Math.round))).toEqual([[0, -40], [0, 25]]);
    expect(sent.map((m) => Math.round(m.endLength! * 10) / 10)).toEqual([5, 5]);
    setHeadDimensionsOn(false);
    expect(await written([a, b, wall])).toEqual([]);
  });

  // Founder review 2026-12-24: the distances of heads on a hidden layer were printed without their heads.
  it("those of heads on a hidden layer go with the layer", async () => {
    const k = factorForRatio(100);
    const scale = { x: k, y: k };
    const page = pageIdOf(SHA, 0);
    show({ calibrations: { [page]: { xFactor: k, yFactor: k, unit: "mm", precision: "0", source: "ratio", ratio: 100 } } });
    const at = "2026-12-24T00:00:00.000Z";
    const id = () => `00000000-0000-7000-8000-${String(++n).padStart(12, "0")}`;
    const [a, b, c] = [1000, 3000, 4800].map((x) => manualHead({ x, y: 1000 }, page, null, "OH", scale, id(), at));
    const jobs: ExportJob[] = [];
    const write: ExportDeps["write"] = async (_, job) => {
      jobs.push(job);
      return { bytes: new Uint8Array(), annotations: 0, flattened: 0, pages: 1 };
    };
    const written = async (markups: Markup[], includeHidden: boolean) => {
      setDocMarkups(SHA, markups);
      await runExport({ pages: [0], includeHidden }, { decode: async () => null, write, save: () => undefined });
      return jobs
        .at(-1)!
        .pages[0].model.markups.filter((m) => m.type === "dimension")
        .map((m) => [m.valueText, m.layer]);
    };
    setDocLayers(SHA, [{ id: HIDDEN, name: "Heads", hidden: true }]);
    setHeadDimensionsOn(true);
    const hidden = [{ ...a, layerId: HIDDEN }, { ...b, layerId: HIDDEN }] as Markup[];
    expect(await written(hidden, false)).toEqual([]);
    expect(await written(hidden, true)).toEqual([["2000", HIDDEN]]);
    // One of them seen, the other not.
    expect(await written([a, { ...b, layerId: HIDDEN } as Markup, c], true)).toEqual([["2000", HIDDEN], ["1800", HIDDEN]]);
    expect(await written([a, { ...b, layerId: HIDDEN } as Markup, c], false)).toEqual([["3800", undefined]]);
    setDocLayers(SHA, []);
    expect(await written([a, b], true)).toEqual([["2000", undefined]]);
  });
});
