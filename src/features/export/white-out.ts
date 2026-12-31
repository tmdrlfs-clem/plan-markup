// White-out straight into the drawing (founder 2026-12-09): a White-out box
// (or polygon) is drawn into the PDF open in its tab as soon as it is placed,
// not kept as a markup: the tab shows the new PDF under the same name, the
// other markups and the scales stay as they are, and Save writes it over the
// file on the computer. Ctrl+Z with no step left (or the toast's Undo) puts
// the drawing back as it was before the last white-out, one at a time.
// White-outs placed in a row are drawn in one after another.

import { toast } from "@/components/ui/toast-store";
import { exportJob } from "@/core/export/from-app";
import type { Markup } from "@/core/schema/markup";
import { editorStore, fallbackStamp, layersOf, markupsOf, registerFallbackUndo, setCoverFlattener } from "@/features/editor";
import { tabsStore, viewerStore } from "@/features/viewer";
import { pageIdOf } from "@/core/calibration/calibration";

import { carried, pageIndexOf, swapIn, type PageSeed } from "./carry";
import { handleOf, rememberHandle } from "./file-handles";
import { burnInWorker, exportBlocked } from "./run-export";

export const WHITE_OUT_FAILED = "The white-out could not be drawn into the drawing. It was kept as a markup.";
export const UNDO_WHITE_OUT = "White-out";

/** Each tab's drawings before its white-outs, the last on top. */
const before = new Map<string, { file: File; at: number }[]>();
/** Each tab's white-outs still being drawn in, in order. */
const queue = new Map<string, Promise<unknown>>();

/** The shown drawing's markups, scales and layers, as they move to a new PDF of the same pages. */
export function seedOf(documentId: string): PageSeed {
  const state = editorStore.getState();
  return { ...carried(documentId, markupsOf(state, documentId)), layers: [...layersOf(state, documentId)] };
}

/** Draws `cover` (placed on `pageIndex`) into tab `tabId`'s drawing; false when it could not. */
async function burn(tabId: string, cover: Markup, pageIndex: number): Promise<boolean> {
  if (exportBlocked()) return false;
  const v = viewerStore.getState();
  // The tab may have moved on (another tab shown): only the shown drawing can be changed.
  if (tabsStore.getState().activeId !== tabId || !v.file || !v.documentId || pageIndex >= v.pageCount) return false;
  const documentId = v.documentId;
  const file = v.file;
  const pageId = pageIdOf(documentId, pageIndex);
  const u = v.pages[pageIndex]?.userUnit;
  const job = exportJob({
    markups: [{ ...cover, pageId }],
    layers: [],
    pages: [{ pageIndex, pageId, calibration: v.calibrations[pageId] ?? null, userUnit: u && u > 0 ? u : 1, rotate: v.pages[pageIndex]?.rotate ?? 0 }],
    author: "",
    images: new Map(),
    includeHidden: true,
  });
  let bytes: Uint8Array | null;
  try {
    bytes = await burnInWorker(new Uint8Array(await file.arrayBuffer()), job);
  } catch {
    bytes = null;
  }
  if (!bytes) return false;
  // Still the same drawing in the same tab after the worker's moment.
  if (tabsStore.getState().activeId !== tabId || viewerStore.getState().documentId !== documentId) return false;
  const next = new File([bytes as Uint8Array<ArrayBuffer>], file.name, { type: "application/pdf" });
  // Save writes over the file the drawing was opened from.
  const handle = handleOf(file);
  if (handle) rememberHandle(next, handle);
  before.set(tabId, [...(before.get(tabId) ?? []), { file, at: fallbackStamp() }]);
  // Founder 2026-12-10: the view does not move; only what was whited out changes.
  return swapIn(tabId, next, seedOf(documentId), { keepView: true });
}

/** The White-out tool's flattener: queued per tab, so white-outs in a row each go in. */
export function flattenCover(documentId: string, cover: Markup, tabId?: string): Promise<boolean> {
  const tab = tabId ?? tabsStore.getState().activeId;
  const pageIndex = pageIndexOf(documentId, cover.pageId);
  if (!tab || pageIndex === null) return Promise.resolve(false);
  const run = (queue.get(tab) ?? Promise.resolve()).then(() => burn(tab, cover, pageIndex)).catch(() => false);
  queue.set(tab, run);
  return run.then((ok) => {
    if (queue.get(tab) === run) queue.delete(tab);
    if (!ok) toast({ title: "White-out not drawn in", description: WHITE_OUT_FAILED, variant: "warning" });
    return ok;
  });
}

/** The white-out Undo would take out in `tabId` (null: none). */
export function whiteOutLabel(tabId: string): string | null {
  return (before.get(tabId)?.length ?? 0) > 0 ? UNDO_WHITE_OUT : null;
}

/** Puts tab `tabId`'s drawing back as it was before its last white-out, with the markups it has now. */
export async function undoWhiteOut(tabId: string): Promise<boolean> {
  const stack = before.get(tabId);
  const prior = stack?.pop();
  if (!prior) return false;
  if (stack!.length === 0) before.delete(tabId);
  const documentId = viewerStore.getState().documentId;
  // The original File object: Save still writes to where it was opened from.
  return swapIn(tabId, prior.file, documentId ? seedOf(documentId) : { markups: [], layers: [], calibrations: [] }, { keepView: true });
}

/** Mounted once in the workspace: White-out draws into the drawing, and Ctrl+Z takes the last one out. */
export function installWhiteOut(): () => void {
  const offFlatten = setCoverFlattener(flattenCover);
  const offUndo = registerFallbackUndo({
    label: (tabId) => whiteOutLabel(tabId),
    at: (tabId) => before.get(tabId)?.at(-1)?.at ?? 0,
    run: (tabId) => {
      if (!whiteOutLabel(tabId)) return false;
      void undoWhiteOut(tabId);
      return true;
    },
  });
  return () => {
    offFlatten();
    offUndo();
  };
}

/** Tests: forgets the tabs' white-outs. */
export function resetWhiteOut(): void {
  before.clear();
  queue.clear();
}
