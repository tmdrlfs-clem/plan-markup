// What moves with a drawing's pages when the app makes a new PDF of them
// (Flatten in place, Unflatten; page editing, founder 2026-12-05): its markups
// and the pages' scales by page index, and its layers. A new document gets
// them as soon as it is known (before its saved set would be looked for), in
// the same tab (swapIn) or a new one (openSeeded). Not undo steps.

import { pageIdOf, type Calibration } from "@/core/calibration/calibration";
import type { Layer } from "@/core/schema/layer";
import type { Markup } from "@/core/schema/markup";
import { applyOp, editorStore, layersOf, markTabUnsaved } from "@/features/editor";
import { openDocument, tabsStore, viewerStore, viewerTabs } from "@/features/viewer";

/** Markups and scales by page index, and the layers. */
export type PageSeed = {
  markups: { pageIndex: number; markup: Markup }[];
  layers: readonly Layer[];
  calibrations: { pageIndex: number; calibration: Calibration }[];
};

/** The page index of `pageId` in document `documentId` (null: another document's). */
export const pageIndexOf = (documentId: string, pageId: string): number | null => {
  const prefix = `${documentId}:`;
  if (!pageId.startsWith(prefix)) return null;
  const i = Number(pageId.slice(prefix.length));
  return Number.isInteger(i) && i >= 0 ? i : null;
};

/** `markups` of `documentId` and its scales (`calibrations`: by page id; the shown drawing's by default), by page index. */
export function carried(
  documentId: string,
  markups: readonly Markup[],
  calibrations: Readonly<Record<string, Calibration | null | undefined>> = viewerStore.getState().calibrations,
): Pick<PageSeed, "markups" | "calibrations"> {
  const byIndex = markups.flatMap((markup) => {
    const pageIndex = pageIndexOf(documentId, markup.pageId);
    return pageIndex === null ? [] : [{ pageIndex, markup }];
  });
  const cals = Object.entries(calibrations).flatMap(([pageId, calibration]) => {
    const pageIndex = pageIndexOf(documentId, pageId);
    return pageIndex === null || !calibration ? [] : [{ pageIndex, calibration }];
  });
  return { markups: byIndex, calibrations: cals };
}

/** Puts `seed` on document `documentId` (its pages past `pageCount` dropped). */
function applySeed(documentId: string, pageCount: number, seed: PageSeed): void {
  if (seed.layers.length > 0) applyOp({ kind: "layers.set", documentId, before: [...layersOf(editorStore.getState(), documentId)], after: [...seed.layers] });
  const cals = Object.fromEntries(seed.calibrations.filter((c) => c.pageIndex < pageCount).map((c) => [pageIdOf(documentId, c.pageIndex), c.calibration as Calibration | null]));
  if (Object.keys(cals).length > 0) applyOp({ kind: "calibrations.set", documentId, before: {}, after: cals });
  const markups = seed.markups.filter((m) => m.pageIndex < pageCount).map(({ pageIndex, markup }) => ({ ...markup, pageId: pageIdOf(documentId, pageIndex) }) as Markup);
  if (markups.length > 0) applyOp({ kind: "markups.add", documentId, markups });
}

/**
 * Puts `seed` on tab `tabId`'s document once it is ready: the open `start` begins, or (no `start`)
 * the one in progress.
 */
function seedWhenReady(tabId: string, seed: PageSeed, start?: () => void): Promise<boolean> {
  return new Promise((resolve) => {
    const seq = { open: start ? -1 : viewerStore.getState().openSeq };
    let done = false;
    const check = (s: ReturnType<typeof viewerStore.getState>): boolean => {
      if (done || s.tabId !== tabId) return done;
      if (seq.open < 0) seq.open = s.openSeq;
      if (s.openSeq !== seq.open || s.status === "error") {
        done = true;
        resolve(false);
        return true;
      }
      if (s.status !== "ready" || !s.documentId) return false;
      done = true;
      applySeed(s.documentId, s.pageCount, seed);
      resolve(true);
      return true;
    };
    const unsubscribe = viewerStore.subscribe((s) => {
      if (check(s)) unsubscribe();
    });
    if (start) start();
    else if (check(viewerStore.getState())) unsubscribe();
  });
}

/**
 * Shows `file` in tab `tabId` instead, with `seed` on it; the new document is not on the computer yet.
 * `keepView`: the same pages, so the page, zoom and position stay. Resolves once seeded (false: it did not open).
 */
export function swapIn(tabId: string, file: File, seed: PageSeed, options: { keepView?: boolean } = {}): Promise<boolean> {
  const seeded = seedWhenReady(tabId, seed, () => viewerTabs.replaceFile(tabId, file, options));
  // The new document's history is empty; it is not on the computer yet.
  markTabUnsaved(tabId);
  return seeded;
}

/** Opens `file` in a new tab with `seed` on it; resolves once seeded (false: no tab was free, or it did not open). */
export function openSeeded(file: File, seed: PageSeed): Promise<boolean> {
  const before = tabsStore.getState().activeId;
  openDocument(file);
  const tabId = tabsStore.getState().activeId;
  if (!tabId || tabId === before) return Promise.resolve(false);
  markTabUnsaved(tabId);
  return seedWhenReady(tabId, seed);
}
