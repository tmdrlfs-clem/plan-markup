import { toast } from "@/components/ui/toast-store";
import { mayHoldSaveRecord } from "@/core/export/save-record";
import { handleOf, rememberHandle } from "@/features/export/file-handles";
import { noteOpenedFile } from "@/features/export/recent-handles";
import { openDocuments } from "@/features/viewer";

export function isPdf(file: File): boolean {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
}

/**
 * Single entry point for Open…, Ctrl+O and drops. Every PDF opens in its own
 * document tab (read locally, never uploaded; Story 3.5); the last one is shown.
 * Other files are skipped with a warning.
 */
export function openFiles(files: readonly File[]): void {
  if (files.length === 0) return;
  const pdfs = files.filter(isPdf);
  if (pdfs.length === 0) {
    toast({ title: "Only PDF files can be opened.", variant: "warning" });
    return;
  }
  void openPdfs(pdfs);
  if (pdfs.length < files.length) toast({ title: "Only PDF files can be opened; the others were skipped.", variant: "warning" });
}

/**
 * A copy of `file` held in memory, keeping its handle. A file picked or dropped
 * is read from the disk each time, and the browser refuses to read it once the
 * file there changed (a Save writing over it): the drawing must not depend on it.
 */
async function inMemory(file: File): Promise<File> {
  try {
    const copy = new File([await file.arrayBuffer()], file.name, { type: file.type || "application/pdf", lastModified: file.lastModified });
    const handle = handleOf(file);
    if (handle) rememberHandle(copy, handle);
    return copy;
  } catch {
    return file;
  }
}

const TAIL_BYTES = 4 * 1024 * 1024;

/** Whether `file` may be a PDF saved here before (its end names the app's record). */
async function maySaved(file: File): Promise<boolean> {
  try {
    return mayHoldSaveRecord(new Uint8Array(await file.slice(Math.max(0, file.size - TAIL_BYTES)).arrayBuffer()));
  } catch {
    return false;
  }
}

/**
 * Save (2026-11-24): a PDF saved here before opens as its original with the
 * markups editable (export/file-save.ts); any other opens as it is. In the order given.
 */
export const CHANGED_OUTSIDE = "Changed in another app";
export const CHANGED_OUTSIDE_DETAIL = "it was saved here, then changed elsewhere, so it opens as it is. Its Plan Markup markups are now part of the drawing.";

async function openPdfs(picked: readonly File[]): Promise<void> {
  const pdfs = await Promise.all(picked.map(inMemory));
  const candidates = await Promise.all(pdfs.map(maySaved));
  if (!candidates.some(Boolean)) {
    openDocuments(pdfs);
    for (const file of pdfs) void noteOpenedFile(file);
    return;
  }
  const { openSavedPdf, seedFromRecord } = await import("@/features/export/file-save");
  const results = await Promise.all(pdfs.map(async (file, i) => ({ file, result: candidates[i] ? await openSavedPdf(file) : null })));
  for (const { file, result } of results) {
    if (result === "changed") toast({ title: CHANGED_OUTSIDE, description: `${file.name}: ${CHANGED_OUTSIDE_DETAIL}`, variant: "info" });
  }
  const opened = results.map(({ file, result }) => ({ file, saved: result === "changed" ? null : result }));
  openDocuments(opened.map(({ file, saved }) => saved?.base ?? file));
  for (const { file, saved } of opened) {
    if (!saved) {
      void noteOpenedFile(file);
      continue;
    }
    const handle = handleOf(file);
    if (handle) rememberHandle(saved.base, handle);
    seedFromRecord(saved.base, saved.record);
    void noteOpenedFile(saved.base);
  }
}
