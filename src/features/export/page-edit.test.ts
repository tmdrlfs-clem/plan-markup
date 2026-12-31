import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@/features/activity/actions", () => ({ recordActivity: vi.fn(async () => ({ ok: true, data: null })) }));
vi.mock("@/features/markup-set/actions", () => ({ ensureMarkupSet: vi.fn(), saveSetCalibrations: vi.fn(), applyMarkupOps: vi.fn(), loadMarkupSet: vi.fn(), hasMarkupsOnOtherVersion: vi.fn(), listMyMarkupSets: vi.fn(), loadMarkupSetPages: vi.fn() }));

import type { Markup } from "@/core/schema/markup";
import { activeUndoLabels, clearUndo, editorStore, fallbackStamp, registerFallbackUndo } from "@/features/editor";
import { clearPickedPages, selectedPages, viewerStore } from "@/features/viewer";
import { pickForMenu, pickPage } from "@/features/viewer/page-selection";

import { moveSeed } from "./page-edit";

const markup = (id: string) => ({ id }) as unknown as Markup;
const cal = { factor: 1 } as never;

afterEach(() => {
  clearPickedPages();
  clearUndo();
});

describe("page editing: markups follow their pages (founder 2026-12-05)", () => {
  it("moves each page's markups and scale, and drops a deleted page's", () => {
    const seed = {
      layers: [],
      markups: [
        { pageIndex: 0, markup: markup("a") },
        { pageIndex: 1, markup: markup("b") },
        { pageIndex: 2, markup: markup("c") },
      ],
      calibrations: [
        { pageIndex: 1, calibration: cal },
        { pageIndex: 2, calibration: cal },
      ],
    };
    // Page 2 (index 1) deleted: 0 → 0, 2 → 1.
    const at = new Map([
      [0, 0],
      [2, 1],
    ]);
    const moved = moveSeed(seed, (i) => at.get(i) ?? null);
    expect(moved.markups.map((m) => [m.markup.id, m.pageIndex])).toEqual([
      ["a", 0],
      ["c", 1],
    ]);
    expect(moved.calibrations.map((c) => c.pageIndex)).toEqual([1]);
  });
});

describe("Thumbnails: picked pages", () => {
  it("Ctrl+click picks the current page and the clicked one; Shift+click picks the run; a plain click clears", () => {
    viewerStore.setState({ documentId: "d", pageCount: 6, pageIndex: 1 });
    expect(selectedPages()).toEqual([1]);
    expect(pickPage(3, { ctrl: true, shift: false })).toBe(true);
    expect(selectedPages()).toEqual([1, 3]);
    expect(pickPage(1, { ctrl: true, shift: false })).toBe(true);
    expect(selectedPages()).toEqual([3]);
    expect(pickPage(4, { ctrl: false, shift: true })).toBe(true);
    expect(selectedPages()).toEqual([1, 2, 3, 4]);
    expect(pickPage(5, { ctrl: false, shift: false })).toBe(false);
    expect(selectedPages()).toEqual([1]);
    // Right-click on a page that is not picked: that page alone.
    pickForMenu(5);
    expect(selectedPages()).toEqual([5]);
  });
});

describe("Undo with no step left: several fallbacks", () => {
  it("undoes what was done last, whichever was registered first", () => {
    const at: Record<string, number> = {};
    const off = ["Flatten", "Remove colour"].map((name) => registerFallbackUndo({ label: () => (at[name] ? name : null), at: () => at[name], run: () => delete at[name] }));
    const label = () => activeUndoLabels(editorStore.getState(), "t1").undo;
    at["Remove colour"] = fallbackStamp();
    at.Flatten = fallbackStamp();
    expect(label()).toBe("Flatten");
    at["Remove colour"] = fallbackStamp();
    expect(label()).toBe("Remove colour");
    delete at["Remove colour"];
    expect(label()).toBe("Flatten");
    off.forEach((f) => f());
  });

  it("asks the last registered first, then the others", () => {
    const flatten = vi.fn(() => true);
    const pages = vi.fn(() => true);
    const offA = registerFallbackUndo({ label: (t) => (t === "t1" ? "Flatten" : null), run: flatten });
    const offB = registerFallbackUndo({ label: (t) => (t === "t2" ? "Delete pages" : null), run: pages });
    expect(activeUndoLabels(editorStore.getState(), "t1").undo).toBe("Flatten");
    expect(activeUndoLabels(editorStore.getState(), "t2").undo).toBe("Delete pages");
    offA();
    offB();
    expect(activeUndoLabels(editorStore.getState(), "t2").undo).toBeNull();
  });
});
