// Page editing (founder 2026-12-05): pages picked in Thumbnails. Ctrl+click
// adds or removes a page, Shift+click picks the run from the current page; a
// plain click goes to the page and picks nothing. The page commands (Delete,
// Extract…) start from the picked pages, or the current page when none are.
// The thumbnails' right-click menu is supplied by the page editing feature.

import type { ReactNode } from "react";
import { createStore } from "zustand/vanilla";

import { viewerStore } from "./viewer-store";

export const pageSelectionStore = createStore<{ documentId: string | null; pages: readonly number[] }>(() => ({ documentId: null, pages: [] }));

/** The thumbnails' right-click menu for the picked pages (null: none). */
export const pageMenuStore = createStore<{ render: ((pages: readonly number[]) => ReactNode) | null }>(() => ({ render: null }));

/** The picked pages of the shown drawing (0-based, in order), or the current page when none are. */
export function selectedPages(): number[] {
  const v = viewerStore.getState();
  const s = pageSelectionStore.getState();
  const picked = s.documentId === v.documentId ? s.pages.filter((p) => p < v.pageCount) : [];
  return picked.length > 0 ? [...picked].sort((a, b) => a - b) : [v.pageIndex];
}

/** Whether page `index` is picked (more than the current page alone). */
export function isPicked(state: { documentId: string | null; pages: readonly number[] }, documentId: string | null, index: number): boolean {
  return state.documentId === documentId && state.pages.includes(index);
}

/** A click on thumbnail `index` (true: it only picked; false: go to the page). */
export function pickPage(index: number, keys: { ctrl: boolean; shift: boolean }): boolean {
  const v = viewerStore.getState();
  const s = pageSelectionStore.getState();
  const mine = s.documentId === v.documentId ? s.pages : [];
  if (keys.shift) {
    const from = Math.min(v.pageIndex, index);
    const to = Math.max(v.pageIndex, index);
    pageSelectionStore.setState({ documentId: v.documentId, pages: Array.from({ length: to - from + 1 }, (_, k) => from + k) });
    return true;
  }
  if (keys.ctrl) {
    // The first Ctrl+click picks the current page too.
    const start = mine.length > 0 ? mine : [v.pageIndex];
    const pages = start.includes(index) ? start.filter((p) => p !== index) : [...start, index];
    pageSelectionStore.setState({ documentId: v.documentId, pages });
    return true;
  }
  clearPickedPages();
  return false;
}

/** Right-click on thumbnail `index`: kept with the picked pages, or picked alone. */
export function pickForMenu(index: number): void {
  const v = viewerStore.getState();
  const s = pageSelectionStore.getState();
  if (s.documentId === v.documentId && s.pages.includes(index)) return;
  pageSelectionStore.setState({ documentId: v.documentId, pages: [index] });
}

export function clearPickedPages(): void {
  pageSelectionStore.setState({ documentId: null, pages: [] });
}
