// Story 12.1 / 12.3 (founder 2026-12-05): page editing. Every edit (delete,
// insert from another PDF or a blank page, extract, split, combine) is one
// new PDF assembled from pages of one or more source PDFs, in order; the app
// then moves each page's markups and scale with it (features/page-edit).
// Framework-free; runs in the export worker.

import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFString, PDFHexString, degrees } from "@cantoo/pdf-lib";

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
  const labels = docs.map(pageLabels);
  const placed: (string | null)[] = [];
  for (const p of picks) {
    if ("allOf" in p) continue;
    placed.push("source" in p ? (labels[p.source]?.[p.pageIndex] ?? null) : null);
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
  // The pages keep their names (sheet numbers in /PageLabels), each page its own.
  if (placed.some((l) => l !== null)) writePageLabels(out, placed);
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

// ---------------------------------------------------------------- page labels

const ROMAN: [number, string][] = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
const roman = (value: number): string => {
  let out = "";
  let n = value;
  for (const [v, r] of ROMAN) {
    while (n >= v) {
      out += r;
      n -= v;
    }
  }
  return out;
};
const letters = (n: number): string => String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.floor((n - 1) / 26) + 1);

const textOf = (o: unknown): string | null => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : null);

/** Each page's label in `doc` (ISO 32000 12.4.2); null for a page with none or a plain page number (and for a document with none). */
export function pageLabels(doc: PDFDocument): (string | null)[] | null {
  const root = doc.catalog.lookup(PDFName.of("PageLabels"));
  if (!(root instanceof PDFDict)) return null;
  const ranges: { start: number; dict: PDFDict }[] = [];
  const walk = (node: PDFDict, depth: number) => {
    if (depth > 32) return;
    const nums = node.lookup(PDFName.of("Nums"));
    if (nums instanceof PDFArray) {
      for (let i = 0; i + 1 < nums.size(); i += 2) {
        const start = nums.lookup(i);
        const dict = nums.lookup(i + 1);
        if (start instanceof PDFNumber && dict instanceof PDFDict) ranges.push({ start: start.asNumber(), dict });
      }
    }
    const kids = node.lookup(PDFName.of("Kids"));
    if (kids instanceof PDFArray) for (let i = 0; i < kids.size(); i++) {
      const kid = kids.lookup(i);
      if (kid instanceof PDFDict) walk(kid, depth + 1);
    }
  };
  walk(root, 0);
  if (ranges.length === 0) return null;
  ranges.sort((a, b) => a.start - b.start);
  const count = doc.getPageCount();
  return Array.from({ length: count }, (_, i) => {
    const r = [...ranges].reverse().find((x) => x.start <= i);
    if (!r) return null;
    const style = r.dict.lookup(PDFName.of("S"));
    const prefix = textOf(r.dict.lookup(PDFName.of("P"))) ?? "";
    const st = r.dict.lookup(PDFName.of("St"));
    const n = (st instanceof PDFNumber ? st.asNumber() : 1) + i - r.start;
    const s = style instanceof PDFName ? style.decodeText() : null;
    const num = s === "D" ? String(n) : s === "r" ? roman(n) : s === "R" ? roman(n).toUpperCase() : s === "a" ? letters(n) : s === "A" ? letters(n).toUpperCase() : "";
    // Plain page numbers are not a name: the page takes its new number where it goes.
    if (s === "D" && prefix === "") return null;
    const label = prefix + num;
    return label === "" ? null : label;
  });
}

/** Gives each page of `doc` its own label (`null`: its page number). */
function writePageLabels(doc: PDFDocument, labels: readonly (string | null)[]): void {
  const c = doc.context;
  const nums: unknown[] = [];
  labels.forEach((label, i) => {
    nums.push(PDFNumber.of(i));
    nums.push(label === null ? c.obj({ S: "D", St: i + 1 }) : c.obj({ P: PDFHexString.fromText(label) }));
  });
  const tree = c.obj({});
  tree.set(PDFName.of("Nums"), c.obj(nums as never));
  doc.catalog.set(PDFName.of("PageLabels"), c.register(tree));
}
