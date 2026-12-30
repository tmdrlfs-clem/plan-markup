import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/features/activity/actions", () => ({ recordActivity: vi.fn(async () => ({ ok: true, data: null })) }));
vi.mock("@/features/markup-set/actions", () => ({ ensureMarkupSet: vi.fn(), saveSetCalibrations: vi.fn(), applyMarkupOps: vi.fn(), loadMarkupSet: vi.fn(), hasMarkupsOnOtherVersion: vi.fn(), listMyMarkupSets: vi.fn(), loadMarkupSetPages: vi.fn() }));
vi.mock("./run-export", () => ({ colourInWorker: vi.fn(), burnInWorker: vi.fn(), exportBlocked: vi.fn(() => null) }));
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

import { resetToasts, toastStore } from "@/components/ui/toast-store";
import type { Markup } from "@/core/schema/markup";
import { activeUndoLabels, clearUndo, editorStore, resetEditor, setDocMarkups, undoActive } from "@/features/editor";
import { tabsStore, viewerStore } from "@/features/viewer";

import { swapIn } from "./carry";
import { handleOf, rememberHandle } from "./file-handles";
import { ALREADY_GREY, COLOUR_FAILED, changeDrawingColour, installRemoveColour, resetRemoveColour } from "./remove-colour";
import { colourInWorker, exportBlocked } from "./run-export";

const DOC = "d".repeat(64);
const markup = {
  id: "00000000-0000-7000-8000-000000000002",
  pageId: `${DOC}:0`,
  createdAt: "2026-12-30T00:00:00.000Z",
  style: { color: "#ff0000", width: 1, fontSize: 10 },
  type: "rectangle",
  points: [
    { x: 0, y: 36 },
    { x: 72, y: 36 },
    { x: 72, y: 0 },
    { x: 0, y: 0 },
  ],
} as Markup;
const original = new File([new Uint8Array([1, 2, 3])], "A101.pdf", { type: "application/pdf" });
const toasts = () => toastStore.getState().visible.map((t) => t.title);
const undoLabel = () => activeUndoLabels(editorStore.getState(), "t1").undo;

let uninstall: () => void;
beforeEach(() => {
  viewerStore.setState({ tabId: "t1", documentId: DOC, file: original, pageCount: 1, pages: [{ width: 595, height: 842, rotate: 0 }], calibrations: {}, status: "ready" });
  tabsStore.setState({ activeId: "t1" } as never);
  setDocMarkups(DOC, [markup]);
  uninstall = installRemoveColour();
});
afterEach(() => {
  uninstall();
  resetRemoveColour();
  resetEditor();
  resetToasts();
  clearUndo();
  vi.clearAllMocks();
});

describe("Remove colour (founder 2026-12-30)", () => {
  it("shows the grey drawing in the same tab, where it was, under its name and file, with its markups", async () => {
    const handle = { name: "A101.pdf" } as never;
    rememberHandle(original, handle);
    vi.mocked(colourInWorker).mockResolvedValue({ bytes: new Uint8Array([7]), done: "removed" });
    await changeDrawingColour("toggle");
    expect(vi.mocked(colourInWorker).mock.calls[0]).toEqual([new Uint8Array([1, 2, 3]), "toggle"]);
    const [tab, file, seed, options] = vi.mocked(swapIn).mock.calls[0];
    expect(tab).toBe("t1");
    expect(file.name).toBe("A101.pdf");
    expect(await handleOf(file)).toBe(handle);
    expect(seed.markups.map((m) => m.markup.id)).toEqual([markup.id]);
    expect(options).toEqual({ keepView: true });
    expect(toasts()).toEqual(["Colour removed"]);
  });

  it("Ctrl+Z with no step left brings the colour back", async () => {
    vi.mocked(colourInWorker).mockResolvedValueOnce({ bytes: new Uint8Array([7]), done: "removed" });
    await changeDrawingColour("toggle");
    expect(undoLabel()).toBe("Remove colour");
    vi.mocked(colourInWorker).mockResolvedValueOnce({ bytes: new Uint8Array([8]), done: "restored" });
    expect(undoActive()).toBe(true);
    await vi.waitFor(() => expect(toasts()).toContain("The colour is back"));
    expect(vi.mocked(colourInWorker).mock.calls[1]).toEqual([new Uint8Array([7]), "restore"]);
    expect(undoLabel()).toBeNull();
    expect(undoActive()).toBe(false);
  });

  it("says so when there is nothing to change, the PDF cannot be changed, or no drawing is open", async () => {
    vi.mocked(colourInWorker).mockResolvedValueOnce({ bytes: null, done: null });
    await changeDrawingColour("remove");
    expect(toastStore.getState().visible.at(-1)?.description).toBe(ALREADY_GREY);
    vi.mocked(colourInWorker).mockResolvedValueOnce(null);
    await changeDrawingColour("remove");
    expect(toastStore.getState().visible.at(-1)?.description).toBe(COLOUR_FAILED);
    vi.mocked(exportBlocked).mockReturnValueOnce("Open a drawing first");
    await changeDrawingColour("remove");
    expect(toastStore.getState().visible.at(-1)?.description).toBe("Open a drawing first");
    expect(vi.mocked(swapIn)).not.toHaveBeenCalled();
    expect(undoLabel()).toBeNull();
  });

  it("another drawing shown meanwhile is left alone", async () => {
    vi.mocked(colourInWorker).mockImplementationOnce(async () => {
      tabsStore.setState({ activeId: "t2" } as never);
      return { bytes: new Uint8Array([7]), done: "removed" };
    });
    await changeDrawingColour("remove");
    expect(vi.mocked(swapIn)).not.toHaveBeenCalled();
  });
});
