import { PDFArray, PDFDict, PDFDocument, PDFName, PDFStream, rgb } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";

import { exportPdf } from "../export/export";
import type { ExportDocument } from "../export/model";
import { CALIBRATION } from "../export/sample-set";
import { clipBytes, clipDataUrl, clipMatrix, clipPdf, quarter } from "./clip";

async function source(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 400]);
  page.drawLine({ start: { x: 100, y: 100 }, end: { x: 300, y: 200 }, thickness: 2, color: rgb(1, 0, 0) });
  return doc.save();
}

const apply = (m: number[], x: number, y: number) => ({ x: m[0]! * x + m[2]! * y + m[4]!, y: m[1]! * x + m[3]! * y + m[5]! });

describe("clip", () => {
  it("cuts the box out as a one-page PDF of its size, turned as shown", async () => {
    const bytes = await clipPdf(await source(), 0, { x0: 50, y0: 80, x1: 350, y1: 230 }, 90);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getPage(0).getSize()).toEqual({ width: 300, height: 150 });
    expect(doc.getPage(0).getRotation().angle).toBe(90);
  });

  it("copies what is drawn into the sheet (flattened markups) and leaves markups still live out", async () => {
    // Founder 2026-11-26: a flattened markup is part of the sheet; one not flattened is not copied.
    const doc = await PDFDocument.create();
    const page = doc.addPage([600, 400]);
    page.drawRectangle({ x: 100, y: 100, width: 50, height: 50, color: rgb(0, 0, 1) });
    const annot = doc.context.obj({ Type: "Annot", Subtype: "Square", Rect: [100, 100, 200, 200] });
    page.node.set(PDFName.of("Annots"), doc.context.obj([doc.context.register(annot)]));
    const out = await PDFDocument.load(await clipPdf(await doc.save(), 0, { x0: 0, y0: 0, x1: 300, y1: 300 }, 0));
    const clipped = out.getPage(0);
    expect(clipped.node.lookupMaybe(PDFName.of("Annots"), PDFArray)?.size() ?? 0).toBe(0);
    // The sheet's drawing is there, as a form drawn on the page.
    const xobjects = clipped.node.Resources()?.lookup(PDFName.of("XObject"), PDFDict);
    const forms = xobjects ? xobjects.values().map((v) => out.context.lookup(v)).filter((v) => v instanceof PDFStream) : [];
    expect(forms.length).toBe(1);
  });

  it("round-trips as a data URL", () => {
    const b = new Uint8Array([37, 80, 68, 70, 0, 255, 128]);
    expect(clipBytes(clipDataUrl(b))).toEqual(b);
    expect(clipBytes("data:image/png;base64,AAAA")).toBeNull();
  });

  it("maps the page as shown onto the corners at every quarter turn", () => {
    // A 30 × 10 page shown unturned on corners at (100, 50)..(130, 40): 1:1.
    const m0 = clipMatrix(30, 10, 0, [{ x: 100, y: 50 }, { x: 130, y: 50 }, { x: 130, y: 40 }, { x: 100, y: 40 }]);
    expect(apply(m0, 0, 0)).toEqual({ x: 100, y: 40 });
    expect(apply(m0, 30, 10)).toEqual({ x: 130, y: 50 });
    // Turned 90°: shown 10 wide, 30 high; its bottom left is shown at the top left.
    const corners = [{ x: 0, y: 30 }, { x: 10, y: 30 }, { x: 10, y: 0 }, { x: 0, y: 0 }] as const;
    const m90 = clipMatrix(30, 10, 90, corners);
    const near = (p: { x: number; y: number }, q: { x: number; y: number }) => {
      expect(p.x).toBeCloseTo(q.x);
      expect(p.y).toBeCloseTo(q.y);
    };
    near(apply(m90, 0, 0), { x: 0, y: 30 });
    near(apply(m90, 0, 10), { x: 10, y: 30 });
    near(apply(m90, 30, 0), { x: 0, y: 0 });
    expect(quarter(-90)).toBe(270);
    expect(quarter(450)).toBe(90);
  });

  it("exports as a stamp whose appearance draws the clip's page", async () => {
    const pdf = await clipPdf(await source(), 0, { x0: 50, y0: 80, x1: 350, y1: 230 }, 0);
    const blank = await (await PDFDocument.create()).save().then(async () => {
      const d = await PDFDocument.create();
      d.addPage([800, 600]);
      return d.save();
    });
    const model: ExportDocument = {
      calibration: CALIBRATION,
      layers: [],
      markups: [
        {
          id: "c1",
          subject: "Select Area",
          author: "Tester",
          type: "pdfClip",
          rect: [10, 10, 160, 85],
          corners: [[10, 85], [160, 85], [160, 10], [10, 10]],
          pdf,
        },
      ],
    } as unknown as ExportDocument;
    const out = await exportPdf(blank, model, { kind: "native", date: new Date(0) });
    expect(out.annotations).toBe(1);
    const doc = await PDFDocument.load(out.bytes);
    const annots = doc.getPage(0).node.Annots();
    expect(annots?.size()).toBe(1);
    const annot = doc.context.lookup(annots!.get(0), PDFDict);
    const ap = annot.lookup(PDFName.of("AP"), PDFDict).lookup(PDFName.of("N"), PDFStream);
    const xo = ap.dict.lookup(PDFName.of("Resources"), PDFDict).lookup(PDFName.of("XObject"), PDFDict);
    const clip = xo.lookup(PDFName.of("Fm0"), PDFStream);
    expect(clip.dict.get(PDFName.of("Subtype"))).toBe(PDFName.of("Form"));
  });
});
