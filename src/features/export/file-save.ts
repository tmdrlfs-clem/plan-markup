"use client";

// Save and Save as (founder 2026-11-24), as in Revu: Save (Ctrl+S) writes the
// drawing's markups into the PDF file it was opened from, as editable
// annotations; Save as… (Ctrl+Shift+S) asks for a new name and place, and Save
// writes there from then on. The markups go to Plan Markup as they change,
// whatever happens to the file.
//
// The write keeps the original PDF's bytes as they are and adds the markups
// after them (core/export/save-record.ts), so opening the saved file again
// here is the same drawing with its markups editable (openSavedPdf below).
//
// Writing over a file needs the browser's File System Access (Chrome, Edge):
// a PDF opened with Open… there is saved in place. Elsewhere (a dropped file
// without a handle, a new blank drawing, Firefox, Safari) the first Save asks
// where to save it, or downloads it when the browser cannot ask.

import { toast } from "@/components/ui/toast-store";
import { pageIdOf } from "@/core/calibration/calibration";
import type { SaveRecord } from "@/core/export/save-record";
import { mayHoldSaveRecord, onlyOurUpdate } from "@/core/export/save-record";
import type { Markup } from "@/core/schema/markup";
import { applyOp, editorStore, layersOf, markTabSaved, markupsOf } from "@/features/editor";
import { flushMarkupSets, whenRestored } from "@/features/markup-set/sync";
import { tabsStore, viewerStore, viewerTabs } from "@/features/viewer";

import { decodeImage, downloadPdf, prepare, readSaveInWorker, saveInWorker } from "./run-export";

export const SAVE_FAILED = "The PDF could not be written.";

/** The browser's file pickers (File System Access), where there are. */
type Picker = {
  showSaveFilePicker?: (options: { suggestedName?: string; types?: { description: string; accept: Record<string, string[]> }[] }) => Promise<FileSystemFileHandle>;
  showOpenFilePicker?: (options: { multiple?: boolean; types?: { description: string; accept: Record<string, string[]> }[] }) => Promise<FileSystemFileHandle[]>;
};
type Permissioned = FileSystemFileHandle & {
  queryPermission?: (d: { mode: "readwrite" }) => Promise<PermissionState>;
  requestPermission?: (d: { mode: "readwrite" }) => Promise<PermissionState>;
};

const PDF_TYPES = [{ description: "PDF", accept: { "application/pdf": [".pdf"] } }];
// Browser automation cannot drive the native pickers: there the hidden file input and downloads stand in.
const picker = (): Picker => (typeof window === "undefined" || navigator.webdriver ? {} : (window as unknown as Picker));

/** Where each opened file was read from (its handle), by the File the tab shows (a drop's comes a moment later). */
const handles = new WeakMap<File, Promise<FileSystemFileHandle | null>>();

/** Open… and drops: `file` was read from `handle` (Save writes back there). */
export function rememberHandle(file: File, handle: FileSystemFileHandle | Promise<FileSystemFileHandle | null>): void {
  handles.set(file, Promise.resolve(handle).catch(() => null));
}

/** The handle `file` was read from, if known. */
export function handleOf(file: File): Promise<FileSystemFileHandle | null> | undefined {
  return handles.get(file);
}

type HandleItem = DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> };

/** A drop of files (Chrome, Edge): their handles, asked for during the drop event (later they are gone). */
export function rememberDropHandles(data: DataTransfer): void {
  const items = Array.from(data.items ?? []).filter((item) => item.kind === "file");
  const files = Array.from(data.files ?? []);
  if (items.length !== files.length) return;
  items.forEach((item, i) => {
    const get = (item as HandleItem).getAsFileSystemHandle;
    if (!get) return;
    rememberHandle(
      files[i],
      get.call(item).then((h) => (h && h.kind === "file" ? (h as FileSystemFileHandle) : null)),
    );
  });
}

/** Open… with the browser's picker where there is one (handles kept for Save); null: there is none. */
export async function pickPdfFiles(): Promise<File[] | null> {
  const open = picker().showOpenFilePicker;
  if (!open) return null;
  let picked: FileSystemFileHandle[];
  try {
    picked = await open({ multiple: true, types: PDF_TYPES });
  } catch {
    return []; // Cancelled.
  }
  const files: File[] = [];
  for (const handle of picked) {
    try {
      const file = await handle.getFile();
      rememberHandle(file, handle);
      files.push(file);
    } catch {
      // Gone or unreadable: skipped.
    }
  }
  return files;
}

async function writable(handle: FileSystemFileHandle): Promise<boolean> {
  const h = handle as Permissioned;
  try {
    if (!h.queryPermission || (await h.queryPermission({ mode: "readwrite" })) === "granted") return true;
    return (await h.requestPermission?.({ mode: "readwrite" })) === "granted";
  } catch {
    return false;
  }
}

const pageIndexOf = (documentId: string, pageId: string): number | null => {
  const prefix = `${documentId}:`;
  if (!pageId.startsWith(prefix)) return null;
  const i = Number(pageId.slice(prefix.length));
  return Number.isInteger(i) && i >= 0 ? i : null;
};

/** What the saved PDF carries for the app (all the drawing's markups, zones and guides too). */
function recordOf(documentId: string, base: Uint8Array): SaveRecord {
  const state = editorStore.getState();
  const v = viewerStore.getState();
  const markups = markupsOf(state, documentId).flatMap((markup) => {
    const pageIndex = pageIndexOf(documentId, markup.pageId);
    return pageIndex === null ? [] : [{ pageIndex, markup }];
  });
  const calibrations = Object.entries(v.calibrations).flatMap(([pageId, calibration]) => {
    const pageIndex = pageIndexOf(documentId, pageId);
    return pageIndex === null || !calibration ? [] : [{ pageIndex, calibration }];
  });
  return { version: 1, baseLength: base.length, baseSha256: documentId, markups, layers: [...layersOf(state, documentId)], calibrations };
}

let busy = false;

/**
 * Save (`as`: Save as…) of the shown drawing. Never throws; says what happened.
 * The target is settled first, while the click still counts as the user's
 * (the browser asks for write access only then).
 */
export async function saveDrawing({ as = false }: { as?: boolean } = {}): Promise<void> {
  const v = viewerStore.getState();
  const tabId = tabsStore.getState().activeId;
  if (!v.file || !v.documentId || !tabId) {
    void flushMarkupSets();
    return;
  }
  if (busy) return;
  busy = true;
  try {
    const file = v.file;
    const documentId = v.documentId;
    let handle = as ? undefined : ((await handles.get(file)) ?? undefined);
    if (handle && !(await writable(handle))) {
      toast({ title: `${file.name} could not be saved`, description: "The browser did not allow writing to the file. Use Save as… to save it somewhere else.", variant: "warning" });
      return;
    }
    const save = picker().showSaveFilePicker;
    if (!handle && save) {
      try {
        handle = await save({ suggestedName: file.name, types: PDF_TYPES });
      } catch {
        return; // Cancelled.
      }
    }
    void flushMarkupSets();
    const ready = await prepare({ pages: Array.from({ length: v.pageCount }, (_, i) => i), includeHidden: true }, decodeImage);
    if (!ready.ok) {
      toast({ title: "Cannot save the PDF", description: ready.reason, variant: "warning" });
      return;
    }
    const out = await saveInWorker(ready.bytes.slice(), ready.job, recordOf(documentId, ready.bytes)).catch(() => null);
    if (!out) {
      toast({ title: "Cannot save the PDF", description: SAVE_FAILED, variant: "danger" });
      return;
    }
    if (!handle) {
      downloadPdf(file.name, out.bytes);
      markTabSaved(tabId);
      toast({ title: `Downloaded ${file.name}`, description: "This browser cannot write to a file on the computer: the PDF went to your downloads.", variant: "success" });
      return;
    }
    try {
      const stream = await handle.createWritable();
      await stream.write(out.bytes as Uint8Array<ArrayBuffer>);
      await stream.close();
    } catch {
      toast({ title: `${handle.name} could not be saved`, description: "The file may be open in another program or read-only. Use Save as… to save it somewhere else.", variant: "danger" });
      return;
    }
    // The tab keeps the original's bytes (the next Save writes from them again); it now goes by the saved name.
    viewerTabs.renameFile(tabId, handle.name);
    const shown = viewerStore.getState().file;
    if (shown) rememberHandle(shown, handle);
    markTabSaved(tabId);
    toast({ title: `Saved ${handle.name}`, description: `${out.annotations} ${out.annotations === 1 ? "markup" : "markups"} in the PDF, editable.`, variant: "success" });
  } finally {
    busy = false;
  }
}

/**
 * A PDF saved here before: the original (the bytes before the app's update,
 * checked against its hash) and the markups to put back when the drawing has
 * none saved in Plan Markup. Null: open the file as it is.
 */
export async function openSavedPdf(file: File): Promise<{ base: File; record: SaveRecord } | null> {
  try {
    const tail = new Uint8Array(await file.slice(Math.max(0, file.size - 4 * 1024 * 1024)).arrayBuffer());
    if (!mayHoldSaveRecord(tail)) return null;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const record = await readSaveInWorker(bytes.slice());
    if (!record || !onlyOurUpdate(bytes, record.baseLength)) return null;
    const base = bytes.slice(0, record.baseLength);
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", base)), (b) => b.toString(16).padStart(2, "0")).join("");
    if (digest !== record.baseSha256) return null;
    return { base: new File([base], file.name, { type: "application/pdf", lastModified: file.lastModified }), record };
  } catch {
    return null;
  }
}

/**
 * Puts the record's markups, layers and scales on the drawing once it is open,
 * unless its markups came back from Plan Markup (they are as new or newer).
 */
export function seedFromRecord(file: File, record: SaveRecord): void {
  const unsubscribe = viewerStore.subscribe((s) => {
    if (s.file !== file && s.fileName !== file.name) return;
    if (s.status === "error") return unsubscribe();
    if (s.status !== "ready" || s.documentId !== record.baseSha256) return;
    unsubscribe();
    const documentId = s.documentId;
    void whenRestored(documentId).then(() => {
      if (markupsOf(editorStore.getState(), documentId).length > 0) return;
      const pageCount = viewerStore.getState().documentId === documentId ? viewerStore.getState().pageCount : 0;
      if (pageCount === 0) return;
      if (record.layers.length > 0 && layersOf(editorStore.getState(), documentId).length === 0) {
        applyOp({ kind: "layers.set", documentId, before: [], after: [...record.layers] });
      }
      const cals = Object.fromEntries(record.calibrations.filter((c) => c.pageIndex < pageCount).map((c) => [pageIdOf(documentId, c.pageIndex), c.calibration]));
      if (Object.keys(cals).length > 0) applyOp({ kind: "calibrations.set", documentId, before: {}, after: cals });
      const markups = record.markups.filter((m) => m.pageIndex < pageCount).map(({ pageIndex, markup }) => ({ ...markup, pageId: pageIdOf(documentId, pageIndex) }) as Markup);
      if (markups.length > 0) applyOp({ kind: "markups.add", documentId, markups });
    });
  });
}
