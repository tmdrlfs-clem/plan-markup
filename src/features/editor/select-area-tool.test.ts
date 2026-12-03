import { PDFDocument } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";

import { clipBytes } from "@/core/markup/clip";
import { MAX_SAVED_MARKUP_LENGTH, markupSchema } from "@/core/schema/markup";

import { PREVIEW_SIDES, selectAreaMarkup, SELECT_AREA_SUBJECT } from "./select-area-tool";

const DOC = "11111111-1111-7111-8111-111111111111";
const PNG = "data:image/png;base64,iVBORw0KGgo=";

async function drawing(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([800, 600]).drawLine({ start: { x: 10, y: 10 }, end: { x: 500, y: 400 } });
  return doc.save();
}

const area = {
  documentId: DOC,
  pageIndex: 0,
  corners: [{ x: 100, y: 300 }, { x: 400, y: 300 }, { x: 400, y: 100 }, { x: 100, y: 100 }] as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }],
  box: { x0: 100, y0: 100, x1: 400, y1: 300 },
  rotate: 0,
};

describe("Select Area", () => {
  it("copies the box as an image markup carrying the part as a PDF", async () => {
    const bytes = await drawing();
    const made = await selectAreaMarkup(area, { read: async () => bytes, preview: async () => PNG }, "2026-11-25T00:00:00.000Z", () => "019a0000-0000-7000-8000-000000000001");
    expect(made?.vector).toBe(true);
    const m = made!.markup;
    expect(markupSchema.safeParse(m).success).toBe(true);
    expect(m).toMatchObject({ type: "image", subject: SELECT_AREA_SUBJECT, points: area.corners, src: PNG });
    const pdf = await PDFDocument.load(clipBytes((m as { pdf: string }).pdf)!);
    expect(pdf.getPage(0).getSize()).toEqual({ width: 300, height: 200 });
  });

  it("is nothing when the drawing cannot be read or drawn", async () => {
    expect(await selectAreaMarkup(area, { read: async () => null, preview: async () => PNG })).toBeNull();
    const bytes = await drawing();
    expect(await selectAreaMarkup(area, { read: async () => bytes, preview: async () => null })).toBeNull();
  });
  // A picture whose size goes with its area: `perPx2` characters per square pixel of the side drawn.
  const sized = (perPx2: number) => async (_pdf: Uint8Array, side: number) => `data:image/png;base64,${"A".repeat(Math.round(side * side * perPx2 / 4) * 4)}`;

  it("keeps the PDF with a smaller picture so the markup can be saved (founder 2026-12-03)", async () => {
    const bytes = await drawing();
    // 3072 px would be ~4.7 MB: too large to save beside the PDF.
    const made = await selectAreaMarkup(area, { read: async () => bytes, preview: sized(0.5) });
    expect(made?.vector).toBe(true);
    const m = made!.markup as { src: string; pdf: string };
    expect(m.src.length + m.pdf.length).toBeLessThanOrEqual(MAX_SAVED_MARKUP_LENGTH);
    expect(m.src.length).toBeLessThan(PREVIEW_SIDES[0] ** 2 * 0.5);
    expect(markupSchema.safeParse(made!.markup).success).toBe(true);
  });

  it("draws each picture size at most once and skips sizes clearly too large", async () => {
    const bytes = await drawing();
    const sides: number[] = [];
    const preview = async (pdf: Uint8Array, side: number) => {
      sides.push(side);
      return sized(0.5)(pdf, side);
    };
    const made = await selectAreaMarkup(area, { read: async () => bytes, preview });
    expect(made).not.toBeNull();
    // Each side is drawn at most once, and sides clearly too large are skipped.
    expect(new Set(sides).size).toBe(sides.length);
    expect(sides.length).toBeLessThan(PREVIEW_SIDES.length);
  });
});
