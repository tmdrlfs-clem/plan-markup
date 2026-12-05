import { PDFDocument, PDFName, PDFString, degrees } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { assemblePdf, formatPageRanges, pageLabels, splitEvery } from "./page-edit";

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

  it("pages keep their labels (sheet numbers) wherever they go", async () => {
    const multi = new Uint8Array(readFileSync(join(__dirname, "../../../fixtures/pdf/multi-page.pdf")));
    const before = pageLabels(await PDFDocument.load(multi));
    const { bytes } = await assemblePdf([multi], [{ source: 0, pageIndex: 2 }, { blankLike: { source: 0, pageIndex: 0 } }, { source: 0, pageIndex: 1 }]);
    const after = pageLabels(await PDFDocument.load(bytes));
    expect(after).toEqual([before![2], null, before![1]]);
  });

  it("reads numbered and prefixed label ranges", async () => {
    const doc = await PDFDocument.create();
    for (let i = 0; i < 5; i++) doc.addPage([100, 100]);
    const c = doc.context;
    doc.catalog.set(PDFName.of("PageLabels"), c.obj({ Nums: [0, c.obj({ S: "r" }), 2, c.obj({ S: "D", P: PDFString.of("A-"), St: 7 })] }));
    expect(pageLabels(doc)).toEqual(["i", "ii", "A-7", "A-8", "A-9"]);
    // Plain numbers are not names.
    doc.catalog.set(PDFName.of("PageLabels"), c.obj({ Nums: [0, c.obj({ S: "D" }), 3, c.obj({ P: PDFString.of("FP-1") })] }));
    expect(pageLabels(doc)).toEqual([null, null, null, "FP-1", "FP-1"]);
  });

  it("writes page lists as ranges and splits every N pages", () => {
    expect(formatPageRanges([4, 0, 1, 2, 7, 8])).toBe("1-3, 5, 8-9");
    expect(splitEvery(5, 2)).toEqual([[0, 1], [2, 3], [4]]);
    expect(splitEvery(3, 0)).toEqual([[0], [1], [2]]);
  });
});
