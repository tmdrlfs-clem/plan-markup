// @vitest-environment jsdom
import "@/test/radix-jsdom";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { factorForRatio, type Calibration } from "@/core/calibration/calibration";
import type { ZoneMarkup } from "@/core/schema/markup";
import { wallDimension } from "@/core/sprinkler/wall-dimensions";
import { NO_USE, newZone, withUse } from "@/core/sprinkler/zone";
import { calibrateStore } from "@/features/calibration";
import { editorStore, markupsOf, resetEditor, setDocMarkups, setSelection } from "@/features/editor/editor-store";
import { undoActive } from "@/features/editor/undo-store";
import { chooseHeadHazard, headHazardStore, rememberedCustom, rememberedHazard } from "@/features/editor/head-place";
import { zoneDrawStore } from "@/features/editor/zone-draw";
import { guideDrawStore } from "@/features/editor/guide-draw";
import { sprinklerWayStore, type SprinklerWay } from "@/features/editor/sprinkler-way";
import { headDimensionsOf, headDimensionsStore, resetHeadDimensions, setHeadDimensionsOn } from "@/features/editor/head-dimensions";
import { endPipeDraw, pipeDrawStore, pipeSettingsStore, setPipeSettings } from "@/features/editor/pipe-draw";
import { tipsStore } from "@/features/tips";
import { registerViewerEngine } from "@/features/viewer/viewer-commands";
import { pickTool, setTool, viewerStore } from "@/features/viewer/viewer-store";
import { resetViewer } from "@/features/viewer/viewer-tabs";

import { EngineHost } from "@/workers/engine.worker";
import type { EngineReply } from "@/core/sprinkler/engine/protocol";

import { coverageStore, resetCoverage } from "@/features/editor/coverage-overlay";

import { headCentre, isHead, manualHead, type HeadMarkup } from "@/core/sprinkler/heads";
import { translateMarkup } from "@/core/markup/geometry";
import { executeOp } from "@/features/editor/undo-store";
import { setArmedStamp, stampStore } from "@/features/tool-chest/stamp-store";

import { AUTO_PLACE_KEY } from "./auto-place";
import { stopLiveCheck, zoneCheckStore } from "./live-check";
import { resetPlaceRun, setEngineChannelFactory } from "./place-run";
import { CALIBRATE_FIRST, NO_ZONES, SprinklerPanel, UNMAPPED_USE, WALLS_GUESS_NOTE, ZONES_TIP, placedWithText } from "./sprinkler-panel";
import { resetRules, rulesStore } from "./rules-store";
import { resetUseMap, useMapStore } from "./use-map-store";

const getUseHazardMap = vi.hoisted(() => vi.fn());
const saveZoneLayouts = vi.hoisted(() => vi.fn(async () => ({ ok: true, data: null })));
const getRuleSetInUse = vi.hoisted(() => vi.fn());
vi.mock("./actions", () => ({ getUseHazardMap: () => getUseHazardMap(), getRuleSetInUse: () => getRuleSetInUse(), saveZoneLayouts }));

vi.mock("@/features/markup-set/actions", () => ({
  ensureMarkupSet: vi.fn(),
  saveSetCalibrations: vi.fn(),
  applyMarkupOps: vi.fn(),
  loadMarkupSet: vi.fn(async () => ({ ok: true, data: null })),
  hasMarkupsOnOtherVersion: vi.fn(async () => ({ ok: true, data: false })),
  listMyMarkupSets: vi.fn(async () => ({ ok: true, data: [] })),
  loadMarkupSetPages: vi.fn(),
}));
vi.mock("@/features/activity/actions", () => ({
  recordActivity: vi.fn(async () => ({ ok: true, data: null })),
}));

const SHEET = { width: 842, height: 595, rotate: 0 };
const k100 = factorForRatio(100);
const CAL: Calibration = {
  xFactor: k100,
  yFactor: k100,
  unit: "mm",
  precision: "0",
  source: "ratio",
  ratio: 100,
};
const ring = (x: number, y: number, w: number, h: number) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];

let n = 0;
function zone(holes: { x: number; y: number }[][] = [], page = 0): ZoneMarkup {
  n++;
  return newZone(
    {
      id: `00000000-0000-7000-8000-${String(n).padStart(12, "0")}`,
      pageId: `doc:${page}`,
      createdAt: "2026-11-12T00:00:00.000Z",
      outer: ring(100, 100, 200, 150),
      holes,
    },
    [],
    CAL,
  );
}

let unregister: () => void = () => undefined;
const reveal = vi.fn();

/** `way`: the way of designing shown (null: the list of the four); pipes with heads along them, unless a test is about another. */
function setup(markups: ZoneMarkup[], calibrations: Record<string, Calibration> = { "doc:0": CAL }, way: SprinklerWay | null = "exposed") {
  sprinklerWayStore.setState({ way, open: way !== null });
  unregister = registerViewerEngine({
    zoomStep: vi.fn(),
    fitPage: vi.fn(),
    fitWidth: vi.fn(),
    rotate: vi.fn(),
    focusCanvas: vi.fn(),
    goToPage: vi.fn(),
    currentPage: 0,
    pageCount: 2,
    revealUserRect: reveal,
  });
  viewerStore.setState({
    status: "ready",
    pageCount: 2,
    pageIndex: 0,
    pages: [SHEET, SHEET],
    documentId: "doc",
    calibrations,
    pageLabels: null,
    sheetLabels: {},
  });
  tipsStore.setState({ seen: [], loaded: true });
  setDocMarkups("doc", markups);
  render(<SprinklerPanel emptyText="Open and calibrate a drawing to place sprinklers." />);
  return userEvent.setup({ delay: null });
}

beforeEach(() => {
  getUseHazardMap.mockReset();
  getUseHazardMap.mockResolvedValue({ ok: false, code: "INTERNAL", message: "" });
  getRuleSetInUse.mockReset();
  getRuleSetInUse.mockResolvedValue({ ok: false, code: "INTERNAL", message: "" });
  // Auto placement is set aside in the app; these tests keep it working.
  localStorage.setItem(AUTO_PLACE_KEY, "1");
});

afterEach(() => {
  unregister();
  reveal.mockReset();
  localStorage.clear();
  headHazardStore.setState({ hazard: "OH" });
  act(() => {
    stopLiveCheck();
    zoneDrawStore.setState({ tool: null });
    resetEditor();
    resetUseMap();
    resetRules();
    resetViewer();
  });
});

describe("SprinklerPanel (Story 9.2)", () => {
  it("asks for a calibration on an uncalibrated page, and opens Calibrate", async () => {
    const user = setup([], {});
    expect(screen.getByText(CALIBRATE_FIRST)).toBeTruthy();
    expect(screen.queryByTestId("sprinkler-checklist")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Calibrate" }));
    expect(calibrateStore.getState().open).toBe(true);
  });

  it("founder 2026-12-30: starts from the four ways; the one chosen shows its own tools with the next one in hand", async () => {
    const user = setup([], undefined, null);
    const ways = () => screen.getAllByRole("button").filter((b) => b.dataset.way);
    expect(["1. Heads", "2. Heads + flexi pipe", "3. Heads on exposed pipe", "4. Auto connect (advanced)"].map((name) => screen.getByText(name).closest("button"))).toEqual(ways());
    // Neither tools nor rooms before one is chosen; the advice is always there.
    for (const id of ["add-head", "add-pipe", "zones-empty", "pipe-settings"]) expect(screen.queryByTestId(id)).toBeNull();
    expect(screen.getByTestId("advisory-notice")).toBeTruthy();

    const armed = () => (stampStore.getState().heads ? "head" : pipeDrawStore.getState().on ? "pipe" : null);
    const choose = async (n: number) => {
      const back = screen.queryByRole("button", { name: "All four ways" });
      if (back) await user.click(back);
      await user.click(ways()[n - 1]);
    };
    await choose(1);
    expect(screen.queryByTestId("add-pipe")).toBeNull();
    expect(screen.getByTestId("zones-empty")).toBeTruthy();
    expect(armed()).toBe("head");
    expect(headDimensionsStore.getState().on).toBe(true);
    // The focus goes on to the new view (the button used is gone), not onto one whose tooltip would cover the tools.
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "1. Heads" }));

    await choose(2);
    expect(armed()).toBe("pipe");
    expect(screen.getByTestId("connect-settings")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Connect by" })).toBeNull();

    await choose(3);
    expect(armed()).toBe("pipe");
    expect(screen.getByTestId("pipe-settings")).toBeTruthy();
    expect(screen.queryByTestId("connect-settings")).toBeNull();

    // Auto connect: the heads first; with heads on the page, the pipe.
    await choose(4);
    expect(armed()).toBe("head");
    expect(screen.getByRole("combobox", { name: "Connect by" })).toBeTruthy();
    const head = manualHead({ x: 5000, y: 5000 }, "doc:0", null, "ELH", { x: 35.28, y: 35.28 }, "00000000-0000-7000-9000-000000000001", "2026-12-30T00:00:00.000Z");
    act(() => setDocMarkups("doc", [head]));
    await choose(4);
    expect(armed()).toBe("pipe");

    // Back to the list: the way it was is marked.
    await user.click(screen.getByRole("button", { name: "All four ways" }));
    expect(ways().map((b) => b.getAttribute("aria-current"))).toEqual([null, null, null, "true"]);
  });

  it("starts from the four ways each time it is opened", () => {
    setup([], undefined, "auto");
    expect(screen.getByTestId("sprinkler-way").dataset.way).toBe("auto");
    cleanup();
    expect(sprinklerWayStore.getState()).toEqual({ way: "auto", open: false });
  });

  it("by default offers the Head tool with its figures and coverage, no zone needed, and no auto placement", async () => {
    localStorage.clear();
    const user = setup([]);
    for (const id of ["place-heads", "add-head-line", "sprinkler-checklist"]) expect(screen.queryByTestId(id)).toBeNull();
    expect(screen.getByTestId("coverage-controls")).toBeTruthy();
    expect(screen.getByTestId("head-figures").textContent).toBe("Circle 2 m radius · max spacing 4 m · max 2 m to walls · max 12 m² per head");
    await user.click(screen.getByRole("combobox", { name: "Hazard class" }));
    await user.click(await screen.findByRole("option", { name: "ELH" }));
    expect(headHazardStore.getState().hazard).toBe("ELH");
    expect(rememberedHazard()).toBe("ELH");
    localStorage.setItem("pm.head-hazard.v1", "OH2"); // one class, OH, since 2026-12-30
    expect(rememberedHazard()).toBe("OH");
    // None chosen in this browser, or nothing that is a class: ELH (founder 2026-12-30).
    localStorage.setItem("pm.head-hazard.v1", "OH9");
    expect(rememberedHazard()).toBe("ELH");
    localStorage.removeItem("pm.head-hazard.v1");
    expect(rememberedHazard()).toBe("ELH");
    expect(screen.getByTestId("head-figures").textContent).toBe("Circle 2.3 m radius · max spacing 4.6 m · max 2.3 m to walls · max 21 m² per head");
    await user.click(screen.getByRole("button", { name: "Head" }));
    expect(stampStore.getState().heads).toBe(true);
  });

  it("founder 2026-12-30: ELH, OH and Custom; Custom's spacing is typed in, from 3 m × 3 m, and is remembered", async () => {
    localStorage.clear();
    const scale = { x: 35.28, y: 35.28 };
    const head = manualHead({ x: 5000, y: 5000 }, "doc:0", null, "ELH", scale, "00000000-0000-7000-9000-000000000001", "2026-12-30T00:00:00.000Z");
    const user = setup([]);
    act(() => setDocMarkups("doc", [head]));
    act(() => setSelection([head.id]));
    const classOf = () => (editorStore.getState().doc.markups.doc[0] as typeof head).head.hazard;
    const choose = async (name: string) => {
      await user.click(screen.getByRole("combobox", { name: "Hazard class" }));
      await user.click(await screen.findByRole("option", { name }));
    };
    const type = async (label: string, v: string) => {
      await user.clear(screen.getByRole("spinbutton", { name: label }));
      await user.type(screen.getByRole("spinbutton", { name: label }), `${v}{Enter}`);
    };
    const shown = () => ["Max spacing", "Max to wall", "Max area", "Min spacing"].map((l) => (screen.getByRole("spinbutton", { name: l }) as HTMLInputElement).value);

    expect(screen.queryByTestId("custom-figures")).toBeNull();
    await user.click(screen.getByRole("combobox", { name: "Hazard class" }));
    expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(["ELH", "OH", "Custom"]);
    await user.click(screen.getByRole("option", { name: "Custom" }));
    expect(shown()).toEqual(["3", "1.5", "9", "1.8"]);
    expect(classOf()).toBe("Custom 3/1.5/9/1.8");
    expect(screen.getByTestId("head-figures").textContent).toContain("Circle 1.5 m radius");
    expect(screen.getByTestId("pipe-figures").textContent).toBe("Next pipe: at most 3 m away");

    // The wall distance and the area follow; one set by hand stays. The selected head goes with it, each change an undo step.
    await type("Max spacing", "3.5");
    expect(shown()).toEqual(["3.5", "1.75", "12.25", "1.8"]);
    await type("Max area", "10");
    await type("Max spacing", "3.6");
    expect(shown()).toEqual(["3.6", "1.8", "10", "1.8"]);
    expect(classOf()).toBe("Custom 3.6/1.8/10/1.8");
    act(() => void undoActive());
    expect(classOf()).toBe("Custom 3.5/1.75/10/1.8");
    await type("Max spacing", "3.6");

    // A max spacing not above the min is refused, and says why.
    await type("Max spacing", "1.5");
    expect(screen.getByText("1.5 m is not above the min spacing, 1.8 m")).toBeTruthy();
    expect(classOf()).toBe("Custom 3.6/1.8/10/1.8");
    // The figure it still has, typed again: no message left.
    await type("Max spacing", "3.6");
    expect(screen.queryByText(/is not above/)).toBeNull();
    await type("Min spacing", "4");
    expect(screen.getByText("4 m is not below the max spacing, 3.6 m")).toBeTruthy();
    await type("Min spacing", "1.2");
    expect(screen.queryByText(/is not below/)).toBeNull();

    // Back from another class: the figures set last, also after a reload.
    await choose("OH");
    expect(classOf()).toBe("OH");
    expect(screen.queryByTestId("custom-figures")).toBeNull();
    await choose("Custom");
    expect(shown()).toEqual(["3.6", "1.8", "10", "1.2"]);
    expect(rememberedHazard()).toBe("Custom 3.6/1.8/10/1.2");
    expect(rememberedCustom()).toBe("Custom 3.6/1.8/10/1.2");
    act(() => chooseHeadHazard("OH", "doc"));
  });

  it("founder 2026-12-30: a room can be Custom; its figures are named as the designer's own", async () => {
    const z = zone();
    setup([z]);
    act(() => setSelection([z.id]));
    act(() => chooseHeadHazard("Custom 3/1.5/9/1.8", "doc"));
    expect(screen.getByTestId("hazard-chip").textContent).toBe("Custom");
    expect(screen.getByTestId("zone-row").textContent).toContain(`${NO_USE} (Custom)`);
    expect(screen.getByTestId("zone-figures").textContent).toContain("Custom · your own figures");
    expect(within(screen.getByTestId("zone-figures")).getByTestId("figure-Smax").textContent).toContain("3 m");
    act(() => chooseHeadHazard("OH", "doc"));
  });

  it("founder's review 2026-12-30: with a head of another class selected, Head and the spacing take the class shown", async () => {
    localStorage.clear();
    act(() => chooseHeadHazard("OH", "doc"));
    const scale = { x: 35.28, y: 35.28 };
    const head = manualHead({ x: 5000, y: 5000 }, "doc:0", null, "ELH", scale, "00000000-0000-7000-9000-000000000001", "2026-12-30T00:00:00.000Z");
    const user = setup([]);
    act(() => setDocMarkups("doc", [head]));
    act(() => setSelection([head.id]));
    expect(screen.getByRole("combobox", { name: "Hazard class" }).textContent).toBe("ELH");
    expect(screen.getByTestId("pipe-figures").textContent).toBe("Next pipe: at most 4.57 m away");
    expect(headHazardStore.getState().hazard).toBe("OH");
    await user.click(screen.getByRole("button", { name: "Head" }));
    expect(headHazardStore.getState().hazard).toBe("ELH");
    expect(rememberedHazard()).toBe("ELH");
    act(() => chooseHeadHazard("OH", "doc"));
  });

  it("shows the tip, the empty checklist and arms Polygon room (Fill zone is hidden)", async () => {
    const user = setup([]);
    expect(screen.getByText(ZONES_TIP)).toBeTruthy();
    expect(screen.getByTestId("zones-empty").textContent).toContain(NO_ZONES);
    // Story 9.12 (FR78): the footer always says layouts are advisory.
    expect(screen.getByTestId("advisory-notice").textContent).toMatch(/advisory\. The designer remains responsible for compliance with NZS 4541/);
    const items = within(screen.getByTestId("sprinkler-checklist")).getAllByRole("listitem");
    expect(items.map((li) => li.getAttribute("data-done"))).toEqual(["false", "false", "false"]);
    expect(screen.queryByRole("button", { name: /Fill zone/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: /Polygon room/ }));
    expect(viewerStore.getState().tool).toBe("area");
    expect(zoneDrawStore.getState().tool).toBe("area");
    // Another tool ends zone mode.
    act(() => setTool("select"));
    expect(zoneDrawStore.getState().tool).toBeNull();
    await user.click(screen.getByRole("button", { name: "Dismiss tip" }));
    expect(screen.queryByText(ZONES_TIP)).toBeNull();
  });

  it("founder 2026-12-30: Rectangle room arms the Rectangle tool to make rooms", async () => {
    const user = setup([]);
    const button = screen.getByRole("button", { name: "Rectangle room" });
    await user.click(button);
    expect(viewerStore.getState().tool).toBe("rectangle");
    expect(zoneDrawStore.getState().tool).toBe("rectangle");
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: /Polygon room/ }).getAttribute("aria-pressed")).toBe("false");
    act(() => setTool("select"));
    expect(button.getAttribute("aria-pressed")).toBe("false");
  });

  it("founder 2026-12-30: distances found by To walls are called a guess for as long as they are on the page", () => {
    const room = zone();
    const wall = wallDimension({ x: 0, y: 0 }, { x: 2000, y: 0 }, room.pageId, { x: 35, y: 35 }, "2026-12-30T00:00:00.000Z");
    setup([room]);
    expect(screen.queryByTestId("walls-guess")).toBeNull();
    act(() => executeOp({ kind: "markups.add", documentId: viewerStore.getState().documentId!, markups: [wall] }, "Add wall distances"));
    expect(screen.getByTestId("walls-guess").textContent).toBe(WALLS_GUESS_NOTE);
  });

  it("the hazard class shown is a selected room's; choosing another changes it", async () => {
    const z = zone();
    const user = setup([z]);
    expect(screen.getByRole("combobox", { name: "Hazard class" }).textContent).toBe(headHazardStore.getState().hazard);
    act(() => setSelection([z.id]));
    expect(screen.getByRole("combobox", { name: "Hazard class" }).textContent).toBe("ELH");
    await user.click(screen.getByRole("combobox", { name: "Hazard class" }));
    await user.click(screen.getByRole("option", { name: "OH" }));
    expect(screen.getByTestId("hazard-chip").textContent).toBe("OH");
    expect(screen.getByTestId("zone-row").textContent).toContain(`${NO_USE} (OH)`);
    expect(screen.queryByTestId("zone-kept-class")).toBeNull();
  });

  it("lists the page's zones with use, hazard and area; a row selects and reveals its zone", async () => {
    const a = zone();
    const other = zone([], 1);
    const user = setup([a, other]);
    const rows = screen.getAllByTestId("zone-row");
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("Room 1");
    expect(rows[0].textContent).toContain("Office");
    expect(within(rows[0]).getByTestId("hazard-chip").textContent).toBe("ELH");
    // 200 × 150 pt at 1:100 is 7.06 m × 5.29 m.
    expect(rows[0].textContent).toMatch(/37\.\d m²/);
    expect(
      within(screen.getByTestId("sprinkler-checklist"))
        .getAllByRole("listitem")
        .map((li) => li.getAttribute("data-done")),
    ).toEqual(["true", "true", "false"]);
    await user.click(within(rows[0]).getByRole("button", { name: /Room 1/ }));
    expect(editorStore.getState().selection.ids).toEqual([a.id]);
    expect(reveal).toHaveBeenCalledWith(0, {
      x: 100,
      y: 100,
      width: 200,
      height: 150,
    });
    expect(rows[0].getAttribute("data-selected")).toBe("true");
    expect(within(rows[0]).getByRole("button", { name: /Room 1/ }).getAttribute("aria-pressed")).toBe("true");
  });

  it("tags a selected zone's holes (undoable)", async () => {
    const z = zone([ring(120, 120, 10, 10)]);
    const user = setup([z]);
    expect(screen.queryByTestId("zone-holes")).toBeNull();
    await user.click(screen.getByRole("button", { name: /Room 1/ }));
    const holes = screen.getByTestId("zone-holes");
    const trigger = within(holes).getByRole("combobox", { name: "Hole 1" });
    expect(trigger.textContent).toContain("Column");
    await user.click(trigger);
    await user.click(await screen.findByRole("option", { name: "Shaft / void" }));
    const saved = editorStore.getState().doc.markups.doc[0] as ZoneMarkup;
    expect(saved.zone.holeTags).toEqual(["shaft"]);
    act(() => void undoActive());
    expect((editorStore.getState().doc.markups.doc[0] as ZoneMarkup).zone.holeTags).toEqual(["column"]);
  });

  it("reads the mapping once; a use change sets the hazard and figures at once (undoable)", async () => {
    getUseHazardMap.mockResolvedValue({
      ok: true,
      data: {
        source: "platform",
        map: { ...useMapStore.getState().map, version: "2", uses: [...useMapStore.getState().map.uses, { use: "Lab", hazard: "OH" }] },
      },
    });
    const z = zone();
    const user = setup([z]);
    await vi.waitFor(() => expect(useMapStore.getState().loaded).toBe(true));
    expect(getUseHazardMap).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: /Room 1/ }));
    const figures = screen.getByTestId("zone-figures");
    expect(figures.textContent).toContain("ELH · NZS 4541 v1");
    expect(within(figures).getByTestId("figure-Amax").textContent).toContain("21 m²");
    expect(within(figures).getByTestId("figure-Smax").textContent).toContain("4.6 m");
    expect(within(figures).getByTestId("mapping-source").textContent).toBe("Platform default mapping v2 (draft, not yet verified)");

    await user.click(screen.getByRole("combobox", { name: "Use of Room 1" }));
    await user.click(await screen.findByRole("option", { name: "Lab (OH)" }));
    expect((editorStore.getState().doc.markups.doc[0] as ZoneMarkup).zone.use).toBe("Lab");
    expect(screen.getByTestId("hazard-chip").textContent).toBe("OH");
    expect(screen.getByTestId("zone-figures").textContent).toContain("OH · NZS 4541 v1");
    expect(within(screen.getByTestId("zone-figures")).getByTestId("figure-Amax").textContent).toContain("12 m²");
    act(() => void undoActive());
    expect(screen.getByTestId("hazard-chip").textContent).toBe("ELH");
  });

  it("a zone keeps its class when the mapping changes; Change to applies the mapping's (Story 10.12)", async () => {
    // The mapping now gives Office OH and no longer names Storage.
    const base = useMapStore.getState().map;
    getUseHazardMap.mockResolvedValue({
      ok: true,
      data: {
        source: "company",
        map: { ...base, version: "3", verified: true, uses: base.uses.filter((u) => u.use !== "Storage").map((u) => (u.use === "Office" ? { ...u, hazard: "OH" } : u)) },
      },
    });
    const office = zone();
    const store = withUse({ ...zone(), id: "00000000-0000-7000-8000-0000000000aa", zone: { ...zone().zone, name: "Store" } }, "Storage");
    expect(office.zone.hazard).toBe("ELH");
    expect(store.zone.hazard).toBe("OH");
    const user = setup([office, store]);
    await vi.waitFor(() => expect(useMapStore.getState().loaded).toBe(true));
    expect(screen.getAllByTestId("hazard-chip").map((c) => c.textContent)).toEqual(["ELH", "OH"]);
    expect(
      within(screen.getByTestId("sprinkler-checklist"))
        .getAllByRole("listitem")
        .map((li) => li.getAttribute("data-done"))[1],
    ).toBe("true");
    expect(screen.getByRole("combobox", { name: "Use of Room 1" }).textContent).toContain("Office (ELH)");
    expect(screen.getByRole("combobox", { name: "Use of Store" }).textContent).toContain("Storage (OH)");

    await user.click(screen.getByRole("button", { name: /Store/ }));
    let kept = screen.getByTestId("zone-kept-class");
    expect(kept.textContent).toContain("This room keeps OH");
    expect(kept.textContent).toContain("Storage is no longer in the mapping.");
    expect(within(kept).queryByRole("button")).toBeNull();
    expect(screen.getByTestId("zone-figures").textContent).toContain("OH · NZS 4541 v1");
    expect(screen.getByTestId("mapping-source").textContent).toBe("Company mapping v3");

    await user.click(screen.getByRole("button", { name: /Room 1/ }));
    kept = screen.getByTestId("zone-kept-class");
    expect(kept.textContent).toContain("This room keeps ELH");
    expect(kept.textContent).toContain("The mapping now gives Office OH.");
    await user.click(within(kept).getByRole("button", { name: "Change to OH" }));
    expect((editorStore.getState().doc.markups.doc[0] as ZoneMarkup).zone).toMatchObject({ use: "Office", hazard: "OH" });
    expect(screen.getAllByTestId("hazard-chip")[0].textContent).toBe("OH");
    expect(screen.queryByTestId("zone-kept-class")).toBeNull();
    act(() => void undoActive());
    expect(screen.getAllByTestId("hazard-chip")[0].textContent).toBe("ELH");
  });

  it("an unmapped use shows ? and asks for a use; the checklist's Uses stays open", async () => {
    getUseHazardMap.mockResolvedValue({ ok: false, code: "INTERNAL", message: "x" });
    const z = zone();
    const user = setup([withUse(z, "Hangar")]);
    expect(screen.getByTestId("hazard-chip").textContent).toBe("?");
    expect(
      within(screen.getByTestId("sprinkler-checklist"))
        .getAllByRole("listitem")
        .map((li) => li.getAttribute("data-done")),
    ).toEqual(["true", "false", "false"]);
    await user.click(screen.getByRole("button", { name: /Room 1/ }));
    expect(screen.getByTestId("zone-figures").textContent).toContain(UNMAPPED_USE);
    expect(screen.getByTestId("mapping-source").textContent).toContain("Built-in default mapping v1");
  });
});

describe("SprinklerPanel Place heads (Story 9.8)", () => {
  beforeEach(() => {
    setEngineChannelFactory(() => {
      const listeners = new Set<(r: EngineReply) => void>();
      const host = new EngineHost((r) => listeners.forEach((fn) => fn(r)));
      return {
        post: (msg) => void host.handle(msg),
        listen: (fn) => {
          listeners.add(fn);
          return () => listeners.delete(fn);
        },
      };
    });
  });
  afterEach(() => {
    act(() => {
      resetPlaceRun();
      resetCoverage();
      resetHeadDimensions();
      endPipeDraw();
      setPipeSettings({ spacing: null, first: 0 });
    });
    setEngineChannelFactory(null);
  });

  it("is off without zones, but still says what it does (a disabled button shows no tooltip)", async () => {
    const user = setup([]);
    const button = screen.getByTestId("place-heads") as HTMLButtonElement;
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.disabled).toBe(false);
    await user.click(button);
    expect(screen.getByTestId("place-status").textContent).not.toMatch(/placed/);
  });

  it("places heads in every zone, reports the outcome and ticks the checklist", async () => {
    const a = zone();
    const user = setup([a]);
    expect(screen.getByTestId("place-heads").textContent).toBe("Auto place heads");
    await user.click(screen.getByTestId("place-heads"));
    await screen.findByText(/head(s)? placed in 1 room\./);
    const heads = (editorStore.getState().doc.markups.doc ?? []).filter((m) => m.type === "ellipse");
    expect(heads.length).toBeGreaterThan(0);
    expect(
      within(screen.getByTestId("sprinkler-checklist"))
        .getAllByRole("listitem")
        .map((li) => li.getAttribute("data-done")),
    ).toEqual(["true", "true", "true"]);
    expect(screen.queryByTestId("place-errors")).toBeNull();
    // Story 9.9: the coverage overlay is on after a run; it toggles, and its shape too.
    const controls = screen.getByTestId("coverage-controls");
    const toggle = within(controls).getByRole("button", { name: "Coverage" });
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(coverageStore.getState().fade).not.toBe("hidden");
    await user.click(within(controls).getByRole("button", { name: "Square" }));
    expect(coverageStore.getState().shape).toBe("square");
    await user.click(toggle);
    expect(coverageStore.getState().on).toBe(false);
    expect((within(controls).getByRole("button", { name: "Circle" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("names the selected zones and shows an error card that reveals the zone", async () => {
    const a = zone();
    const b = withUse({ ...zone(), zone: { ...zone().zone, name: "Store" } }, "Hangar");
    const user = setup([a, b]);
    await user.click(screen.getByRole("button", { name: /Store/ }));
    expect(screen.getByTestId("place-heads").textContent).toBe("Auto place heads (1 selected)");
    await user.click(screen.getByTestId("place-heads"));
    const card = await screen.findByTestId("place-error");
    expect(card.textContent).toContain("Store: not placed");
    expect(card.textContent).toContain("Choose a use");
    reveal.mockReset();
    await user.click(within(card).getByRole("button", { name: "Show in drawing" }));
    expect(reveal).toHaveBeenCalledWith(0, { x: 100, y: 100, width: 200, height: 150 });
    expect(editorStore.getState().selection.ids).toEqual([b.id]);
  });

  it("Story 9.10: shows each zone's live check, confirms a re-run's scope and keeps an edited head", async () => {
    const a = zone();
    const user = setup([a]);
    await user.click(screen.getByTestId("place-heads"));
    await screen.findByText(/placed in 1 room\./);
    expect((await screen.findByTestId("zone-check")).getAttribute("data-tone")).toBe("pass");
    const heads = () => (editorStore.getState().doc.markups.doc ?? []).filter(isHead);

    // A head dragged onto the wall: the row says so (the move is one undo step and makes it manual).
    const h = heads()[0];
    act(() => executeOp({ kind: "markups.update", documentId: "doc", before: [h], after: [translateMarkup(h, { x: 100 - headCentre(h).x, y: 0 })] }, "Move markup"));
    await vi.waitFor(() => expect(screen.getByTestId("zone-check").getAttribute("data-tone")).toBe("error"));
    expect(screen.getByTestId("zone-check").textContent).toMatch(/rule break/);
    const moved = heads().find((x) => x.id === h.id) as HeadMarkup;
    expect(moved.head.kind).toBe("manual");

    // Re-running confirms what it replaces and keeps; Cancel does nothing.
    await user.click(screen.getByTestId("place-heads"));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Re-place 1 room, keep 1 edited head")).toBeTruthy();
    expect(dialog.textContent).toContain("Heads you moved or added stay where they are");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(heads().map((x) => x.id)).toContain(h.id);

    await user.click(screen.getByTestId("place-heads"));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Re-place 1 room" }));
    await screen.findByText(/placed in 1 room\./);
    const kept = heads().find((x) => x.id === h.id);
    expect(kept?.head.kind).toBe("manual");
    expect(kept?.points).toEqual(moved.points);
  });

  it("Story 9.10: Add head arms the Stamp tool in head mode; arming a Tool Chest tool ends it", async () => {
    const user = setup([zone()]);
    const add = screen.getByTestId("add-head");
    await user.click(add);
    expect(viewerStore.getState().tool).toBe("stamp");
    expect(stampStore.getState().heads).toBe(true);
    expect(screen.getByTestId("add-head").getAttribute("aria-pressed")).toBe("true");
    act(() => setArmedStamp({ id: "t", name: "Bell", content: null as never, imageSrc: null, device: null }));
    expect(stampStore.getState().heads).toBe(false);
    expect(screen.getByTestId("add-head").getAttribute("aria-pressed")).toBe("false");
    await user.click(screen.getByTestId("add-head"));
    act(() => setTool("select"));
    expect(stampStore.getState().heads).toBe(false);
  });
  it("Dimensions toggles the head dimensions once heads are placed (off by default)", async () => {
    const user = setup([zone()]);
    expect(screen.queryByRole("button", { name: "Show all" })).toBeNull();
    await user.click(screen.getByTestId("place-heads"));
    await screen.findByText(/placed in 1 room\./);
    const toggle = await screen.findByTestId("head-dimensions");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    await user.click(toggle);
    expect(headDimensionsStore.getState().on).toBe(true);
    expect(screen.getByTestId("head-dimensions").getAttribute("aria-pressed")).toBe("true");
    const SHA = viewerStore.getState().documentId!;
    const dims = headDimensionsOf(markupsOf(editorStore.getState(), SHA), () => ({ calibration: Object.values(viewerStore.getState().calibrations)[0], userUnit: 1 }));
    expect(dims.length).toBeGreaterThan(0);
    await user.click(screen.getByTestId("head-dimensions"));
    expect(headDimensionsStore.getState().on).toBe(false);
  });
  it("Pipe arms the Line tool in pipe mode and switches the dimensions on; picking Line again ends it", async () => {
    const user = setup([]);
    await user.click(screen.getByTestId("add-pipe"));
    expect(viewerStore.getState().tool).toBe("line");
    expect(screen.getByTestId("add-pipe").getAttribute("aria-pressed")).toBe("true");
    expect(headDimensionsStore.getState().on).toBe(true);
    act(() => pickTool("line"));
    expect(viewerStore.getState().tool).toBe("line");
    expect(screen.getByTestId("add-pipe").getAttribute("aria-pressed")).toBe("false");
    // Dimensions the designer switched off stay off.
    act(() => setHeadDimensionsOn(false));
    await user.click(screen.getByTestId("add-pipe"));
    expect(headDimensionsStore.getState().on).toBe(false);
    act(() => setTool("select"));
    expect(screen.getByTestId("add-pipe").getAttribute("aria-pressed")).toBe("false");
  });
  it("Head spacing is the class's maximum until one is set, and says what it allows", async () => {
    const user = setup([]);
    const field = () => screen.getByLabelText("Head spacing") as HTMLInputElement;
    expect(field().value.replace(/\D/g, "")).toBe("4000");
    expect(screen.getByTestId("pipe-figures").textContent).toBe("Next pipe: at most 3 m away");
    act(() => chooseHeadHazard("ELH", "doc"));
    expect(field().value.replace(/\D/g, "")).toBe("4600");
    const set = async (v: string) => {
      await user.clear(field());
      await user.type(field(), `${v}{Enter}`);
    };
    await set("5000");
    expect(screen.getByTestId("pipe-figures").textContent).toBe("Over the maximum spacing of 4.6 m");
    await set("1500");
    expect(screen.getByTestId("pipe-figures").textContent).toBe("Under the minimum spacing of 1.8 m");
    await set("3000");
    act(() => chooseHeadHazard("OH", "doc"));
    expect(field().value.replace(/\D/g, "")).toBe("3000");
    expect(screen.getByTestId("pipe-figures").textContent).toBe("Next pipe: at most 4 m away");
    await set("4000");
    expect(pipeSettingsStore.getState().spacing).toBeNull();
  });
  it("Add head line arms the Line tool in head-line mode; another tool ends it", async () => {
    const user = setup([zone()]);
    await user.click(screen.getByTestId("add-head-line"));
    expect(viewerStore.getState().tool).toBe("line");
    expect(guideDrawStore.getState().on).toBe(true);
    expect(screen.getByTestId("add-head-line").getAttribute("aria-pressed")).toBe("true");
    act(() => setTool("select"));
    expect(guideDrawStore.getState().on).toBe(false);
    expect(screen.getByTestId("add-head-line").getAttribute("aria-pressed")).toBe("false");
  });
  it("Story 9.11: the selected zone's report lists its breaks; a row zooms to its break; changes are announced", async () => {
    const a = zone();
    const user = setup([a]);
    await user.click(screen.getByTestId("place-heads"));
    await screen.findByText(/placed in 1 room\./);
    await screen.findByTestId("zone-check");
    // No report until the zone is selected; then a clean one.
    expect(screen.queryByTestId("zone-report")).toBeNull();
    await user.click(screen.getByRole("button", { name: /Room 1/ }));
    const report = await screen.findByTestId("zone-report");
    expect(within(report).getByTestId("report-hazard").textContent).toContain(screen.getByTestId("hazard-chip").textContent);
    expect(within(report).getByTestId("report-ruleset").textContent).toContain("nzs4541 v1");
    expect(within(report).getByTestId("report-pass")).toBeTruthy();

    // A head pushed onto the wall: the report lists the break; the change is announced once it holds.
    const heads = () => (editorStore.getState().doc.markups.doc ?? []).filter(isHead);
    const h = heads()[0];
    act(() => executeOp({ kind: "markups.update", documentId: "doc", before: [h], after: [translateMarkup(h, { x: 100 - headCentre(h).x, y: 0 })] }, "Move markup"));
    const list = await screen.findByTestId("rule-breaks");
    const first = within(list).getAllByTestId("rule-break")[0];
    expect(first.textContent).toMatch(/Rule break:/);
    await vi.waitFor(() => expect(screen.getByTestId("zone-status-live").textContent).toMatch(/^Room 1: \d+ rule breaks?/), { timeout: 2000 });

    reveal.mockReset();
    await user.click(first);
    expect(reveal).toHaveBeenCalledTimes(1);
    expect(within(screen.getByTestId("rule-breaks")).getAllByTestId("rule-break")[0].getAttribute("aria-current")).toBe("true");
    expect(zoneCheckStore.getState().focus?.zoneId).toBe(a.id);
  });

  it("Story 9.11: a zone the engine cannot place shows Infeasible", async () => {
    const thin = newZone({ id: "00000000-0000-7000-8000-0000000009f1", pageId: "doc:0", createdAt: "2026-11-12T00:00:00.000Z", outer: ring(100, 100, 200, 1), holes: [] }, [], CAL);
    const user = setup([thin]);
    await user.click(screen.getByTestId("place-heads"));
    await screen.findByTestId("place-error");
    const badge = screen.getByTestId("zone-check");
    expect(badge.getAttribute("data-tone")).toBe("infeasible");
    expect(badge.textContent).toBe("Infeasible");
  });

  it("Story 10.13: uses the rule figures in use and says which version a zone's heads were placed with", async () => {
    const a = zone();
    const user = setup([a]);
    await vi.waitFor(() => expect(getRuleSetInUse).toHaveBeenCalledTimes(1));
    await user.click(screen.getByRole("button", { name: /Room 1/ }));
    expect(screen.queryByTestId("zone-placed-with")).toBeNull();
    await user.click(screen.getByTestId("place-heads"));
    await screen.findByText(/head(s)? placed in 1 room\./);
    expect(screen.getByTestId("zone-placed-with").textContent).toBe("Heads placed with NZS 4541 v1.");

    // The platform admin confirms v2: the figures shown and the check follow; the heads still say v1.
    const base = rulesStore.getState().rules;
    act(() => rulesStore.setState({ rules: { ...base, version: "2", hazards: { ...base.hazards, ELH: { ...base.hazards.ELH, Amax: 20 } } }, loaded: true }));
    const figures = screen.getByTestId("zone-figures");
    expect(figures.textContent).toContain("ELH · NZS 4541 v2");
    expect(within(figures).getByTestId("figure-Amax").textContent).toContain("20 m²");
    expect(screen.getByTestId("zone-placed-with").textContent).toBe(
      "Heads placed with NZS 4541 v1. The figures in use are now NZS 4541 v2: the check uses them. Auto place heads again to lay the room out with them.",
    );
    await vi.waitFor(() => expect(zoneCheckStore.getState().reports[a.id]?.ruleSet).toEqual({ id: "nzs4541", version: "2", verified: true }));
  });

  it("Story 10.13: placedWithText", () => {
    const v = (version: string) => ({ id: "nzs4541", version });
    expect(placedWithText([], v("1"))).toBeNull();
    expect(placedWithText([v("2")], v("2"))).toBe("Heads placed with NZS 4541 v2.");
    expect(placedWithText([v("2"), v("1")], v("2"))).toContain("Heads placed with NZS 4541 v2 and NZS 4541 v1. The figures in use are now NZS 4541 v2");
  });
});
