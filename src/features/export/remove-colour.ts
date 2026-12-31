// Remove colour (founder 2026-12-30): the whole drawing in black and grey, with
// the markups flattened into it, so that what is drawn on it now stands out.
// Every page, in the PDF open in the tab (core/pdf/grey.ts), as White-out does:
// the markups and the scales stay, and Save writes it over the file. The
// button again (or Tools → Bring colour back, Ctrl+Z with no step left, the
// toast's Undo) brings the colour back, also in a PDF saved and opened again.

import { toast } from "@/components/ui/toast-store";
import type { ColourChange } from "@/core/pdf/grey";
import { fallbackStamp, registerFallbackUndo } from "@/features/editor";
import { tabsStore, viewerStore } from "@/features/viewer";

import { swapIn } from "./carry";
import { handleOf, rememberHandle } from "./file-handles";
import { colourInWorker, exportBlocked } from "./run-export";
import { seedOf } from "./white-out";

export const COLOUR_FAILED = "The drawing's colour could not be changed. The PDF may be protected or damaged.";
export const NO_COLOUR_REMOVED = "The colour of this drawing has not been removed.";
export const ALREADY_GREY = "This drawing has no colour left to remove.";

/** Tabs whose colour was removed in this page, and when: Ctrl+Z with no step left brings it back. */
const greyTabs = new Map<string, number>();
let busy = false;

/** Changes the shown drawing's colour and says what happened; never throws. */
export async function changeDrawingColour(change: ColourChange): Promise<void> {
  const blocked = exportBlocked();
  if (blocked) return void toast({ title: "Cannot change the colour", description: blocked, variant: "warning" });
  const failed = () => void toast({ title: "Cannot change the colour", description: COLOUR_FAILED, variant: "danger" });
  const tabId = tabsStore.getState().activeId;
  const { file, documentId } = viewerStore.getState();
  if (busy) return;
  if (!tabId || !file || !documentId) return failed();
  busy = true;
  try {
    const out = await colourInWorker(new Uint8Array(await file.arrayBuffer()), change).catch(() => null);
    if (!out) return failed();
    if (!out.bytes) return void toast({ title: "Nothing to change", description: change === "restore" ? NO_COLOUR_REMOVED : ALREADY_GREY, variant: "info" });
    // Still the same drawing in the same tab after the worker's moment.
    if (tabsStore.getState().activeId !== tabId || viewerStore.getState().documentId !== documentId) return failed();
    const next = new File([out.bytes as Uint8Array<ArrayBuffer>], file.name, { type: "application/pdf" });
    // Save writes over the file the drawing was opened from.
    const handle = handleOf(file);
    if (handle) rememberHandle(next, handle);
    if (out.done === "removed") greyTabs.set(tabId, fallbackStamp());
    else greyTabs.delete(tabId);
    if (!(await swapIn(tabId, next, seedOf(documentId), { keepView: true }))) return;
    if (out.done === "restored") return void toast({ title: "The colour is back", variant: "success" });
    toast({
      title: "Colour removed",
      description: "The drawing is black and grey. Markups on it keep their colours.",
      variant: "success",
      // Only while it is the drawing shown: the toast may outlast it.
      action: { label: "Undo", onAction: () => void (tabsStore.getState().activeId === tabId ? changeDrawingColour("restore") : undefined) },
    });
  } catch {
    failed();
  } finally {
    busy = false;
  }
}

/** Mounted once in the workspace: Ctrl+Z brings the colour back. */
export function installRemoveColour(): () => void {
  return registerFallbackUndo({
    label: (tabId) => (greyTabs.has(tabId) ? "Remove colour" : null),
    at: (tabId) => greyTabs.get(tabId) ?? 0,
    run: (tabId) => {
      if (!greyTabs.has(tabId)) return false;
      void changeDrawingColour("restore");
      return true;
    },
  });
}

/** Tests: forgets the tabs. */
export function resetRemoveColour(): void {
  greyTabs.clear();
}
