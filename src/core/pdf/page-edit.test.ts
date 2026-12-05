import { PDFDocument, degrees } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";

import { assemblePdf, formatPageRanges, splitEvery } from "./page-edit";

/** A PDF whose pages are `widths` wide (page i is i + 1 in its title text), 200 high. */
async function pdf(widths: number[], rotate?: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (const w of widths) {
    const page = doc.addPage([w, 200]);
    if (rotate) page.setRotation(degrees(rotate));
  }
  return doc.save();
}

const widthsOf = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).getPages().map((p) => p.getWidth());

describe("page editing (Story 12.1 / 12.3, founder 2026-12-05)", () => {
  it("keeps, reorders and drops pages of one PDF", async () => {
    const a = await pdf([100, 200, 300]);
    const { bytes, sourcePages } = await assemblePdf([a], [
      { source: 0, pageIndex: 2 },
      { source: 0, pageIndex: 0 },
    ]);
    expect(sourcePages).toEqual([3]);
    expect(await widthsOf(bytes)).toEqual([300, 100]);
  });

  it("inserts every page of another PDF and blank pages the size and turn of a page", async () => {
    const a = await pdf([100, 200], 90);
    const b = await pdf([400, 500, 600]);
    const { bytes, sourcePages } = await assemblePdf([a, b], [{ source: 0, pageIndex: 0 }, { allOf: 1 }, { blankLike: { source: 0, pageIndex: 1 } }, { source: 0, pageIndex: 1 }]);
    expect(sourcePages).toEqual([2, 3]);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPages().map((p) => p.getWidth())).toEqual([100, 400, 500, 600, 200, 200]);
    expect(doc.getPage(4).getRotation().angle).toBe(90);
  });

  it("refuses no pages and pages that do not exist", async () => {
    const a = await pdf([100]);
    await expect(assemblePdf([a], [])).rejects.toThrow();
    await expect(assemblePdf([a], [{ source: 0, pageIndex: 1 }])).rejects.toThrow();
  });

  it("writes page lists as ranges and splits every N pages", () => {
    expect(formatPageRanges([4, 0, 1, 2, 7, 8])).toBe("1-3, 5, 8-9");
    expect(splitEvery(5, 2)).toEqual([[0, 1], [2, 3], [4]]);
    expect(splitEvery(3, 0)).toEqual([[0], [1], [2]]);
  });
});
