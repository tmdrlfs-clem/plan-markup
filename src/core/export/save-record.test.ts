import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { PDFArray, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";

import { DEFAULT_MARKUP_STYLE, type Markup } from "@/core/schema/markup";

import { exportJobPdf } from "./export";
import { exportJob } from "./from-app";
import { mayHoldSaveRecord, onlyOurUpdate, readSaveRecord, type SaveRecord } from "./save-record";

const FIXTURES = path.join(__dirname, "..", "..", "..", "fixtures", "pdf");
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

const rect = (id: string, pageId: string): Markup =>
  ({
    id,
    pageId,
    createdAt: "2026-11-24T00:00:00Z",
    style: DEFAULT_MARKUP_STYLE,
    type: "rectangle",
    points: [
      { x: 50, y: 120 },
      { x: 150, y: 120 },
      { x: 150, y: 50 },
      { x: 50, y: 50 },
    ],
  }) as Markup;

async function saved(file: string) {
  const original = new Uint8Array(readFileSync(path.join(FIXTURES, file)));
  const docId = sha(original);
  const P0 = `${docId}:0`;
  const markup = rect("00000000-0000-7000-8000-000000000001", P0);
  const record: SaveRecord = { version: 1, baseLength: original.length, baseSha256: docId, markups: [{ pageIndex: 0, markup }], layers: [], calibrations: [] };
  const job = exportJob({ markups: [markup], layers: [], pages: [{ pageIndex: 0, pageId: P0, calibration: null, userUnit: 1 }], author: "Kim", images: new Map(), includeHidden: true });
  const out = await exportJobPdf(original, job, new Date("2026-11-24T00:00:00Z"), { save: record });
  return { original, record, out };
}

describe("Save: the markups as an incremental update the app can take back (founder 2026-11-24)", () => {
  for (const file of ["snap.pdf", "multi-page.pdf", "vector-a3.pdf", "scales.pdf"]) {
    it(`${file}: the original stays byte for byte at the start; the annotation and the record follow`, async () => {
      const { original, record, out } = await saved(file);
      expect(out.annotations).toBe(1);
      expect(out.bytes.length).toBeGreaterThan(original.length);
      expect(sha(out.bytes.subarray(0, original.length))).toBe(record.baseSha256);
      expect(mayHoldSaveRecord(out.bytes)).toBe(true);
      expect(onlyOurUpdate(out.bytes, record.baseLength)).toBe(true);

      const doc = await PDFDocument.load(out.bytes);
      expect(readSaveRecord(doc)).toEqual(record);
      const annots = doc.getPage(0).node.lookup(PDFName.of("Annots"), PDFArray);
      expect(annots.size()).toBeGreaterThanOrEqual(1);
    });
  }

  it("a second update from another program after ours is noticed", async () => {
    const { record, out } = await saved("snap.pdf");
    const doc = await PDFDocument.load(out.bytes, { forIncrementalUpdate: true });
    doc.getPage(0).drawText("later");
    const again = await doc.save({ useObjectStreams: false });
    expect(sha(again.subarray(0, record.baseLength))).toBe(record.baseSha256);
    expect(onlyOurUpdate(again, record.baseLength)).toBe(false);
  });

  it("a PDF with a compressed cross-reference (object streams, as CAD tools write) saves the same way and pdf.js reads the annotation", async () => {
    const made = await PDFDocument.create();
    made.addPage([842, 595]).drawText("SHEET", { x: 10, y: 10, size: 12 });
    const original = await made.save({ useObjectStreams: true });
    expect(new TextDecoder("latin1").decode(original)).toMatch(/\/Type\s*\/XRef/);
    const docId = sha(original);
    const markup = rect("00000000-0000-7000-8000-000000000002", `${docId}:0`);
    const record: SaveRecord = { version: 1, baseLength: original.length, baseSha256: docId, markups: [{ pageIndex: 0, markup }], layers: [], calibrations: [] };
    const job = exportJob({ markups: [markup], layers: [], pages: [{ pageIndex: 0, pageId: `${docId}:0`, calibration: null, userUnit: 1 }], author: "Kim", images: new Map(), includeHidden: true });
    const out = await exportJobPdf(original, job, new Date("2026-11-24T00:00:00Z"), { save: record });
    expect(sha(out.bytes.subarray(0, original.length))).toBe(docId);
    expect(readSaveRecord(await PDFDocument.load(out.bytes))).toEqual(record);
    const pdf = await getDocument({ data: out.bytes.slice(), verbosity: 0 }).promise;
    const annots = await (await pdf.getPage(1)).getAnnotations();
    expect(annots.map((a: { subtype: string }) => a.subtype)).toContain("Square");
    await pdf.cleanup();
  });

  it("an ordinary PDF has no record", async () => {
    const plain = new Uint8Array(readFileSync(path.join(FIXTURES, "snap.pdf")));
    expect(mayHoldSaveRecord(plain)).toBe(false);
    expect(readSaveRecord(await PDFDocument.load(plain))).toBeNull();
  });
});
