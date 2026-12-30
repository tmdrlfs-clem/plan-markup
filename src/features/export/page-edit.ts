// Story 12.1 / 12.3 (founder 2026-12-05): page editing. Delete and Insert
// change the drawing in its tab: the tab shows the new PDF under the same
// name, each page's markups and scale moved with it, and Save writes it over
// the file on the computer (the close prompt asks before then). Ctrl+Z with
// no step left (or the toast's Undo) puts the drawing back as it was.
// Extract, Split and Combine open what they make in new tabs (not on the
// computer until Save as…), markups following their pages. The PDFs are
// assembled in the export worker (core/pdf/page-edit.ts).

import { toast } from "@/components/ui/toast-store";
import { MAX_TABS } from "@/core/documents/tabs";
import type { PagePick } from "@/core/pdf/page-edit";
import { formatPageRanges, splitEvery } from "@/core/pdf/page-edit";
import type { Layer } from "@/core/schema/layer";
import { editorStore, fallbackStamp, layersOf, markupsOf } from "@/features/editor";
import { tabsStore, viewerStore, viewerTabs } from "@/features/viewer";

import { carried, openSeeded, swapIn, type PageSeed } from "./carry";
import { handleOf, rememberHandle } from "./file-handles";
import { assembleInWorker, downloadPdf, exportBlocked } from "./run-export";

export const EDIT_FAILED = "The pages could not be changed. The PDF may be protected or damaged.";
export const ALL_PAGES = "A drawing needs at least one page: delete fewer pages.";

export type PageEditResult = { ok: true; message: string } | { ok: false; reason: string };

/** The shown drawing: its tab, file, document, pages, markups and scales (null: none to edit). */
function shown() {
  if (exportBlocked()) return null;
  const v = viewerStore.getState();
  const tabId = tabsStore.getState().activeId;
  if (!tabId || !v.file || !v.documentId) return null;
  const state = editorStore.getState();
  const documentId = v.documentId;
  return {
    tabId,
    file: v.file,
    documentId,
    pageCount: v.pageCount,
    seed: { ...carried(documentId, markupsOf(state, documentId), v.calibrations), layers: [...layersOf(state, documentId)] } satisfies PageSeed,
  };
}
type Shown = NonNullable<ReturnType<typeof shown>>;

const bytesOf = async (file: File): Promise<Uint8Array> => new Uint8Array(await file.arrayBuffer());
const pdfFile = (bytes: Uint8Array, name: string) => new File([bytes as Uint8Array<ArrayBuffer>], name, { type: "application/pdf" });
const stemOf = (name: string) => name.replace(/\.pdf$/i, "").trim() || "drawing";
const pages = (n: number) => `${n} ${n === 1 ? "page" : "pages"}`;

/** `seed`'s pages moved: page i goes to `to(i)` (null: dropped with its markups). */
export function moveSeed(seed: PageSeed, to: (pageIndex: number) => number | null): PageSeed {
  return {
    layers: seed.layers,
    markups: seed.markups.flatMap((m) => {
      const pageIndex = to(m.pageIndex);
      return pageIndex === null ? [] : [{ ...m, pageIndex }];
    }),
    calibrations: seed.calibrations.flatMap((c) => {
      const pageIndex = to(c.pageIndex);
      return pageIndex === null ? [] : [{ ...c, pageIndex }];
    }),
  };
}

// ---------------------------------------------------------------- undo

/** Each edited tab's drawing before its last page edit (Ctrl+Z with no step left puts it back). */
const before = new Map<string, { file: File; seed: PageSeed; label: string; at: number }>();

/** The page edit Undo would take back in `tabId` (null: none). */
export function pageEditLabel(tabId: string): string | null {
  return before.get(tabId)?.label ?? null;
}

/** When that page edit was made (registerFallbackUndo's `at`). */
export const pageEditAt = (tabId: string): number => before.get(tabId)?.at ?? 0;

/** Puts tab `tabId`'s drawing back as it was before its last page edit. */
export async function undoPageEdit(tabId: string): Promise<boolean> {
  const prior = before.get(tabId);
  if (!prior) return false;
  before.delete(tabId);
  // The original File object: Save still writes to where it was opened from.
  return swapIn(tabId, prior.file, prior.seed);
}

/** Shows `bytes` in the drawing's tab under its own name, its pages' markups moved by `to`. */
async function replaceShown(d: Shown, bytes: Uint8Array, to: (pageIndex: number) => number | null, label: string): Promise<boolean> {
  const file = pdfFile(bytes, d.file.name);
  // Save writes over the file the drawing was opened from (founder 2026-12-05).
  const handle = handleOf(d.file);
  if (handle) rememberHandle(file, handle);
  before.set(d.tabId, { file: d.file, seed: d.seed, label, at: fallbackStamp() });
  return swapIn(d.tabId, file, moveSeed(d.seed, to));
}

/** Still the same drawing in the same tab after the worker's moment. */
const stillShown = (d: Shown) => tabsStore.getState().activeId === d.tabId && viewerStore.getState().documentId === d.documentId;

// ---------------------------------------------------------------- edits

/** Deletes `indices` (0-based) from the shown drawing; their markups go with them. */
export async function deletePages(indices: readonly number[]): Promise<PageEditResult> {
  const d = shown();
  if (!d) return { ok: false, reason: EDIT_FAILED };
  const gone = new Set(indices.filter((i) => i >= 0 && i < d.pageCount));
  if (gone.size === 0) return { ok: false, reason: "Choose the pages to delete." };
  const keep = Array.from({ length: d.pageCount }, (_, i) => i).filter((i) => !gone.has(i));
  if (keep.length === 0) return { ok: false, reason: ALL_PAGES };
  const out = await assembleInWorker([await bytesOf(d.file)], keep.map((pageIndex) => ({ source: 0, pageIndex })));
  if (!out || !stillShown(d)) return { ok: false, reason: EDIT_FAILED };
  const at = new Map(keep.map((old, i) => [old, i]));
  await replaceShown(d, out.bytes, (i) => at.get(i) ?? null, "Delete pages");
  return { ok: true, message: `Deleted ${pages(gone.size)} (${formatPageRanges([...gone])}).` };
}

/** What Insert puts in: pages of a PDF (`indices`: which, all when absent) or `count` blank pages the size of the page beside them. */
export type InsertSource = { file: File; indices?: readonly number[] } | { blank: number };

/** Inserts `source` before page `at` (0-based; pageCount: at the end) of the shown drawing. */
export async function insertPages(source: InsertSource, at: number): Promise<PageEditResult> {
  const d = shown();
  if (!d) return { ok: false, reason: EDIT_FAILED };
  const where = Math.max(0, Math.min(d.pageCount, Math.round(at)));
  const sources: Uint8Array[] = [await bytesOf(d.file)];
  let inserted: PagePick[];
  if ("blank" in source) {
    const like = { source: 0, pageIndex: Math.min(where, d.pageCount - 1) };
    inserted = Array.from({ length: Math.max(1, Math.round(source.blank)) }, () => ({ blankLike: like }));
  } else {
    let other: Uint8Array;
    try {
      other = await bytesOf(source.file);
    } catch {
      return { ok: false, reason: `${source.file.name} could not be read.` };
    }
    sources.push(other);
    if (source.indices && source.indices.length === 0) return { ok: false, reason: "Choose the pages to insert." };
    inserted = source.indices ? source.indices.map((pageIndex) => ({ source: 1, pageIndex })) : [{ allOf: 1 }];
  }
  const picks: PagePick[] = [
    ...Array.from({ length: where }, (_, i) => ({ source: 0, pageIndex: i })),
    ...inserted,
    ...Array.from({ length: d.pageCount - where }, (_, i) => ({ source: 0, pageIndex: where + i })),
  ];
  const out = await assembleInWorker(sources, picks);
  if (!out || !stillShown(d)) return { ok: false, reason: "blank" in source ? EDIT_FAILED : `${source.file.name} could not be inserted. It may not be a PDF, or it is protected.` };
  const n = "blank" in source ? inserted.length : (source.indices?.length ?? out.sourcePages[1]);
  await replaceShown(d, out.bytes, (i) => (i < where ? i : i + n), "Insert pages");
  const what = "blank" in source ? (n === 1 ? "a blank page" : `${n} blank pages`) : `${pages(n)} of ${source.file.name}`;
  return { ok: true, message: `Inserted ${what} ${where === d.pageCount ? "at the end" : `before page ${where + 1}`}.` };
}

/** Opens `built` drawings as new tabs; those past the tab limit are downloaded. */
async function openAll(built: readonly { file: File; seed: PageSeed }[]): Promise<{ opened: number; downloaded: number }> {
  let opened = 0;
  let downloaded = 0;
  for (const b of built) {
    if (viewerTabs.count < MAX_TABS && (await openSeeded(b.file, b.seed))) opened++;
    else {
      downloadPdf(b.file.name, new Uint8Array(await b.file.arrayBuffer()));
      downloaded++;
    }
  }
  return { opened, downloaded };
}

/** Opens `parts` (page indices of the shown drawing) as new tabs named by `nameOf`, markups following (null: failed). */
async function openParts(d: Shown, parts: readonly (readonly number[])[], nameOf: (i: number) => string): Promise<{ opened: number; downloaded: number } | null> {
  const source = await bytesOf(d.file);
  const built: { file: File; seed: PageSeed }[] = [];
  for (const [i, part] of parts.entries()) {
    const out = await assembleInWorker([source], part.map((pageIndex) => ({ source: 0, pageIndex })));
    if (!out) return null;
    const at = new Map(part.map((old, k) => [old, k]));
    built.push({ file: pdfFile(out.bytes, nameOf(i)), seed: moveSeed(d.seed, (p) => at.get(p) ?? null) });
  }
  return openAll(built);
}

const partsMessage = (made: string, r: { opened: number; downloaded: number }) =>
  `${made}${r.opened > 0 ? ` Opened in ${r.opened === 1 ? "a new tab" : `${r.opened} new tabs`}.` : ""}${r.downloaded > 0 ? ` ${r.downloaded} went to your downloads (${MAX_TABS} drawings can be open at once).` : ""}`;

/** Extracts `indices` of the shown drawing into a new tab (with their markups); `remove`: deleted from the drawing too. */
export async function extractPages(indices: readonly number[], remove: boolean): Promise<PageEditResult> {
  const d = shown();
  if (!d) return { ok: false, reason: EDIT_FAILED };
  const part = [...new Set(indices.filter((i) => i >= 0 && i < d.pageCount))].sort((a, b) => a - b);
  if (part.length === 0) return { ok: false, reason: "Choose the pages to extract." };
  if (remove && part.length === d.pageCount) return { ok: false, reason: "Extracting every page leaves nothing behind: clear “Delete them from this drawing”." };
  const range = formatPageRanges(part);
  // Deleted from the drawing first (its tab stays shown until that is done), then the new tab opens.
  if (remove) {
    const out = await deletePages(part);
    if (!out.ok) return out;
  }
  const r = await openParts(d, [part], () => `${stemOf(d.file.name)} (pages ${range}).pdf`);
  if (!r) return { ok: false, reason: EDIT_FAILED };
  return { ok: true, message: partsMessage(`Extracted ${pages(part.length)} (${range})${remove ? " and deleted them from the drawing" : ""}.`, r) };
}

/** Splits the shown drawing into `parts` (page indices each), opened as new tabs; the drawing stays as it is. */
export async function splitDrawing(parts: readonly (readonly number[])[]): Promise<PageEditResult> {
  const d = shown();
  if (!d) return { ok: false, reason: EDIT_FAILED };
  const clean = parts.map((p) => p.filter((i) => i >= 0 && i < d.pageCount)).filter((p) => p.length > 0);
  if (clean.length < 2) return { ok: false, reason: "That makes one part: choose fewer pages per part, or more ranges." };
  const stem = stemOf(d.file.name);
  const r = await openParts(d, clean, (i) => `${stem} (part ${i + 1} of ${clean.length}).pdf`);
  if (!r) return { ok: false, reason: EDIT_FAILED };
  return { ok: true, message: partsMessage(`Split into ${clean.length} parts.`, r) };
}

/** Split every `size` pages. */
export function splitEveryParts(pageCount: number, size: number): number[][] {
  return splitEvery(pageCount, size);
}

/** One drawing to combine: an open one (its markups follow its pages) or a PDF from the computer. */
export type CombineItem = { tabId: string } | { file: File };

/** Combines `items` in order into one new drawing in a new tab, each open drawing's markups and scales with its pages. */
export async function combineDrawings(items: readonly CombineItem[]): Promise<PageEditResult> {
  if (items.length < 2) return { ok: false, reason: "Choose at least two drawings to combine." };
  const open = new Map(viewerTabs.readyDrawings().map((t) => [t.tabId, t]));
  const state = editorStore.getState();
  const sources: Uint8Array[] = [];
  const parts: ({ kind: "tab"; seed: PageSeed } | { kind: "file" })[] = [];
  for (const item of items) {
    if ("tabId" in item) {
      const t = open.get(item.tabId);
      if (!t) return { ok: false, reason: "A drawing to combine was closed. Choose again." };
      sources.push(await bytesOf(t.file));
      parts.push({ kind: "tab", seed: { ...carried(t.documentId, markupsOf(state, t.documentId), t.calibrations), layers: [...layersOf(state, t.documentId)] } });
    } else {
      try {
        sources.push(await bytesOf(item.file));
      } catch {
        return { ok: false, reason: `${item.file.name} could not be read.` };
      }
      parts.push({ kind: "file" });
    }
  }
  const out = await assembleInWorker(sources, sources.map((_, s) => ({ allOf: s })));
  if (!out) return { ok: false, reason: "The drawings could not be combined. One may not be a PDF, or it is protected." };
  // Each drawing's pages follow the ones before it.
  const seed: PageSeed = { markups: [], calibrations: [], layers: [] };
  const layers = new Map<string, Layer>();
  let offset = 0;
  parts.forEach((part, s) => {
    if (part.kind === "tab") {
      const moved = moveSeed(part.seed, (i) => i + offset);
      seed.markups.push(...moved.markups);
      seed.calibrations.push(...moved.calibrations);
      for (const l of part.seed.layers) if (!layers.has(l.id)) layers.set(l.id, l);
    }
    offset += out.sourcePages[s];
  });
  const firstName = "tabId" in items[0] ? (open.get(items[0].tabId)?.file.name ?? "drawing") : items[0].file.name;
  const r = await openAll([{ file: pdfFile(out.bytes, `${stemOf(firstName)} (combined).pdf`), seed: { ...seed, layers: [...layers.values()] } }]);
  return { ok: true, message: partsMessage(`Combined ${items.length} drawings (${pages(offset)}).`, r) };
}

/** The toast after an edit (Delete and Insert offer Undo). */
export function announce(out: PageEditResult, title: string, undoTab?: string): void {
  if (!out.ok) return void toast({ title: `Cannot ${title.toLowerCase()}`, description: out.reason, variant: "warning" });
  toast({
    title,
    description: out.message,
    variant: "success",
    ...(undoTab ? { action: { label: "Undo", onAction: () => void undoPageEdit(undoTab) } } : {}),
  });
}
