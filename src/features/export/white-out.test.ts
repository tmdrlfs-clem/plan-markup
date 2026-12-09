import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/features/activity/actions", () => ({ recordActivity: vi.fn(async () => ({ ok: true, data: null })) }));
vi.mock("@/features/markup-set/actions", () => ({ ensureMarkupSet: vi.fn(), saveSetCalibrations: vi.fn(), applyMarkupOps: vi.fn(), loadMarkupSet: vi.fn(), hasMarkupsOnOtherVersion: vi.fn(), listMyMarkupSets: vi.fn(), loadMarkupSetPages: vi.fn() }));
vi.mock("./run-export", () => ({ burnInWorker: vi.fn(async () => new Uint8Array([9, 9])), exportBlocked: () => null }));
// The tab shows the new file (its document id is the same here: only the file matters).
vi.mock("./carry", async (actual) => ({
  ...(await actual<typeof import("./carry")>()),
  swapIn: vi.fn(async (_tab: string, file: File) => {
    const { tabsStore, viewerStore } = await import("@/features/viewer");
    viewerStore.setState({ file });
    tabsStore.setState({ activeId: _tab } as never);
    return true;
  }),
}));

import { DEFAULT_COVER_STYLE, type Markup } from "@/core/schema/markup";
import { clearUndo, resetEditor, setDocMarkups, undoActive } from "@/features/editor";
import { tabsStore, viewerStore } from "@/features/viewer";

import { swapIn } from "./carry";
import { burnInWorker } from "./run-export";
import { flattenCover, installWhiteOut, resetWhiteOut, whiteOutLabel } from "./white-out";

const DOC = "d".repeat(64);
const cover: Markup = {
  id: "00000000-0000-7000-8000-000000000001",
  pageId: `${DOC}:0`,
  createdAt: "2026-12-09T00:00:00.000Z",
  style: DEFAULT_COVER_STYLE,
  type: "whiteout",
  points: [
    { x: 0, y: 36 },
    { x: 72, y: 36 },
    { x: 72, y: 0 },
    { x: 0, y: 0 },
  ],
};
const other = { ...cover, id: "00000000-0000-7000-8000-000000000002", type: "rectangle", style: { color: "#ff0000", width: 1, fontSize: 10 } } as Markup;
const original = new File([new Uint8Array([1, 2, 3])], "A101.pdf", { type: "application/pdf" });

let uninstall: () => void;
beforeEach(() => {
  viewerStore.setState({ tabId: "t1", documentId: DOC, file: original, pageCount: 1, pages: [{ width: 595, height: 842, rotate: 0 }], calibrations: {}, status: "ready" });
  tabsStore.setState({ activeId: "t1" } as never);
  setDocMarkups(DOC, [other]);
  uninstall = installWhiteOut();
});
afterEach(() => {
  uninstall();
  resetWhiteOut();
  resetEditor();
  clearUndo();
  vi.clearAllMocks();
});

describe("White-out straight into the drawing (founder 2026-12-09)", () => {
  it("draws only the cover into the PDF, keeps the name and the other markups", async () => {
    expect(await flattenCover(DOC, cover, "t1")).toBe(true);
    const job = vi.mocked(burnInWorker).mock.calls[0][1];
    expect(job.pages).toHaveLength(1);
    expect(job.pages[0].model.markups.map((m) => m.type)).toEqual(["whiteout"]);
    expect(job.pages[0].flatten).toEqual([cover.id]);
    const [tab, file, seed, options] = vi.mocked(swapIn).mock.calls[0];
    expect(tab).toBe("t1");
    expect(file.name).toBe("A101.pdf");
    expect(seed.markups.map((m) => m.markup.id)).toEqual([other.id]);
    // Founder 2026-12-10: the page view does not move.
    expect(options).toEqual({ keepView: true });
    expect(whiteOutLabel("t1")).toBe("White-out");
  });

  it("Ctrl+Z with no step left puts the drawing back as it was, one white-out at a time", async () => {
    await flattenCover(DOC, cover, "t1");
    await flattenCover(DOC, { ...cover, id: "00000000-0000-7000-8000-000000000003" }, "t1");
    expect(vi.mocked(swapIn)).toHaveBeenCalledTimes(2);
    expect(undoActive()).toBe(true);
    await Promise.resolve();
    // The second white-out's drawing back: the file before it (the first's result).
    expect(vi.mocked(swapIn).mock.calls[2][1]).not.toBe(original);
    expect(undoActive()).toBe(true);
    await Promise.resolve();
    // Then the original File object (Save still writes where it came from), with the markups now.
    expect(vi.mocked(swapIn).mock.calls[3][1]).toBe(original);
    expect(vi.mocked(swapIn).mock.calls[3][3]).toEqual({ keepView: true });
    expect(vi.mocked(swapIn).mock.calls[3][2].markups.map((m) => m.markup.id)).toEqual([other.id]);
    expect(whiteOutLabel("t1")).toBeNull();
    expect(undoActive()).toBe(false);
  });

  it("another tab shown meanwhile: not drawn in", async () => {
    tabsStore.setState({ activeId: "t2" } as never);
    expect(await flattenCover(DOC, cover, "t1")).toBe(false);
    expect(burnInWorker).not.toHaveBeenCalled();
  });
});
