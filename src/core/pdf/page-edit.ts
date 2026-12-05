// Story 12.1 / 12.3 (founder 2026-12-05): page editing. Every edit (delete,
// insert from another PDF or a blank page, extract, split, combine) is one
// new PDF assembled from pages of one or more source PDFs, in order; the app
// then moves each page's markups and scale with it (features/page-edit).
// Framework-free; runs in the export worker.

import { PDFDocument, degrees } from "@cantoo/pdf-lib";

/** Pages of the result: a source's page, every page of a source, or a blank page the size (and turn) of one. */
export type PagePick = { source: number; pageIndex: number } | { allOf: number } | { blankLike: { source: number; pageIndex: number } };

/**
 * A new PDF of `picks` from `sources` (each picked page copied with its own content and
 * annotations), and how many pages each source has.
 */
export async function assemblePdf(sources: readonly Uint8Array[], given: readonly PagePick[]): Promise<{ bytes: Uint8Array; sourcePages: number[] }> {
  const docs = await Promise.all(sources.map((b) => PDFDocument.load(b, { updateMetadata: false, ignoreEncryption: true })));
  const sourcePages = docs.map((d) => d.getPageCount());
  const picks = given.flatMap((p): PagePick[] => {
    if (!("allOf" in p)) return [p];
    if (!docs[p.allOf]) throw new RangeError("No such source");
    return Array.from({ length: sourcePages[p.allOf] }, (_, pageIndex) => ({ source: p.allOf, pageIndex }));
  });
  if (picks.length === 0) throw new RangeError("A PDF needs at least one page");
  const out = await PDFDocument.create({ updateMetadata: false });
  // Copy each source's pages in one go (shared resources copied once), then place them in order.
  const wanted = sources.map(() => new Set<number>());
  for (const p of picks) {
    if ("allOf" in p) continue;
    const ref = "source" in p ? p : p.blankLike;
    const doc = docs[ref.source];
    if (!doc || !Number.isInteger(ref.pageIndex) || ref.pageIndex < 0 || ref.pageIndex >= doc.getPageCount()) throw new RangeError("No such page");
    if ("source" in p) wanted[p.source].add(p.pageIndex);
  }
  const copied = await Promise.all(
    docs.map(async (doc, s) => {
      const indices = [...wanted[s]];
      const pages = indices.length > 0 ? await out.copyPages(doc, indices) : [];
      return new Map(indices.map((i, k) => [i, pages[k]]));
    }),
  );
  for (const p of picks) {
    if ("allOf" in p) continue;
    if ("source" in p) {
      out.addPage(copied[p.source].get(p.pageIndex)!);
      continue;
    }
    const like = docs[p.blankLike.source].getPage(p.blankLike.pageIndex);
    const box = like.getMediaBox();
    const page = out.addPage([box.width, box.height]);
    page.setMediaBox(box.x, box.y, box.width, box.height);
    const turn = like.getRotation().angle;
    if (turn) page.setRotation(degrees(turn));
  }
  return { bytes: await out.save({ useObjectStreams: false, updateFieldAppearances: false }), sourcePages };
}

/** Pages as the user types them: "1-3, 5" (0-based indices in, 1-based ranges out). */
export function formatPageRanges(indices: readonly number[]): string {
  const sorted = [...new Set(indices)].sort((a, b) => a - b);
  const runs: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    runs.push(i === j ? `${sorted[i] + 1}` : `${sorted[i] + 1}-${sorted[j] + 1}`);
    i = j + 1;
  }
  return runs.join(", ");
}

/** Split: every `size` pages of `pageCount` (the last part may be shorter). */
export function splitEvery(pageCount: number, size: number): number[][] {
  const n = Math.max(1, Math.floor(size));
  const parts: number[][] = [];
  for (let i = 0; i < pageCount; i += n) parts.push(Array.from({ length: Math.min(n, pageCount - i) }, (_, k) => i + k));
  return parts;
}
