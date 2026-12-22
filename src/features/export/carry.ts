// What moves with a drawing's pages when the app makes a new PDF of them
// (Flatten in place, Unflatten; page editing, founder 2026-12-05): its markups
// and the pages' scales by page index, and its layers. A new document gets
// them as soon as it is known (before its saved set would be looked for), in
// the same tab (swapIn) or a new one (openSeeded). Not undo steps.

import { pageIdOf, type Calibration } from "@/core/calibration/calibration";
import { uuidv7 } from "@/core/ids/uuid";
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

/** Each carried markup's ids, one per document it has been on (its lineage), by `${documentId} ${id}`. */
const lineages = new Map<string, Map<string, string>>();
const lineageKey = (documentId: string, id: string) => `${documentId} ${id}`;

/**
 * Founder 2026-12-10: the id markup `id` of document `from` has on document `to`. A markup id is
 * one markup on the server, in one drawing: the same id on another document's drawing was refused
 * ("not allowed"), and that refusal held back every save after it. So a markup gets a new id the
 * first time it moves to another document, and its old one when it moves back (Undo of a
 * White-out or a page edit), where the server and the editor still know it by that id.
 */
export function carriedId(from: string | null, to: string, id: string, newId: () => string = uuidv7): string {
  if (from === to) return id;
  const lineage = (from !== null ? lineages.get(lineageKey(from, id)) : undefined) ?? new Map(from !== null ? [[from, id]] : []);
  let next = lineage.get(to);
  if (next === undefined) {
    next = newId();
    lineage.set(to, next);
  }
  for (const [documentId, known] of lineage) lineages.set(lineageKey(documentId, known), lineage);
  return next;
}

/** The document a page id belongs to (null: not a page id of a document). */
const documentOf = (pageId: string): string | null => {
  const at = pageId.lastIndexOf(":");
  return at > 0 ? pageId.slice(0, at) : null;
};

/** `markups` (each on its own document's page) as they are on document `to`, page `pageIndex`: their ids there, and a head's zone by its id there. */
export function carriedTo(to: string, markups: readonly { pageIndex: number; markup: Markup }[], newId: () => string = uuidv7): Markup[] {
  return markups.map(({ pageIndex, markup }) => {
    const from = documentOf(markup.pageId);
    const moved = { ...markup, id: carriedId(from, to, markup.id, newId), pageId: pageIdOf(to, pageIndex) } as Markup;
    return markup.head?.zoneId ? ({ ...moved, head: { ...markup.head, zoneId: carriedId(from, to, markup.head.zoneId, newId) } } as Markup) : moved;
  });
}

/** Puts `seed` on document `documentId` (its pages past `pageCount` dropped), the markups by their ids there. */
function applySeed(documentId: string, pageCount: number, seed: PageSeed): void {
  if (seed.layers.length > 0) applyOp({ kind: "layers.set", documentId, before: [...layersOf(editorStore.getState(), documentId)], after: [...seed.layers] });
  const cals = Object.fromEntries(seed.calibrations.filter((c) => c.pageIndex < pageCount).map((c) => [pageIdOf(documentId, c.pageIndex), c.calibration as Calibration | null]));
  if (Object.keys(cals).length > 0) applyOp({ kind: "calibrations.set", documentId, before: {}, after: cals });
  const markups = carriedTo(documentId, seed.markups.filter((m) => m.pageIndex < pageCount));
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
