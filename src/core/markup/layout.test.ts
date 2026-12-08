import { describe, expect, it } from "vitest";

import { DEFAULT_MARKUP_STYLE, markupSchema, type Markup } from "@/core/schema/markup";

import { fromMm, layoutOf, resizable, sheetFrame, toMm, withLayout, type LayoutPage } from "./layout";

const rect = (x0: number, y0: number, x1: number, y1: number, type = "rectangle"): Markup =>
  markupSchema.parse({
    id: "00000000-0000-7000-8000-000000000001",
    pageId: "doc:0",
    createdAt: "2026-12-09T00:00:00.000Z",
    style: DEFAULT_MARKUP_STYLE,
    type,
    points: [
      { x: x0, y: y1 },
      { x: x1, y: y1 },
      { x: x1, y: y0 },
      { x: x0, y: y0 },
    ],
  });

// An A4 portrait page (595 × 842 pt), its box from the origin.
const A4: LayoutPage = { view: [0, 0, 595, 842], width: 595, height: 842, rotate: 0 };

describe("Properties > Layout (founder 2026-12-09)", () => {
  it("measures the box from the sheet's top left, in mm on paper", () => {
    const box = layoutOf([rect(72, 742, 144, 770)], A4)!;
    expect(box).toEqual({ x: 72, y: 72, width: 72, height: 28 });
    expect(toMm(box.x, A4)).toBeCloseTo(25.4);
    expect(fromMm(25.4, A4)).toBeCloseTo(72);
  });

  it("maps to the sheet as shown and back for every /Rotate", () => {
    for (const rotate of [0, 90, 180, 270]) {
      const page: LayoutPage = { view: [10, 20, 605, 862], width: rotate % 180 ? 842 : 595, height: rotate % 180 ? 595 : 842, rotate };
      const f = sheetFrame(page);
      const p = { x: 100, y: 200 };
      const back = f.fromSheet(f.toSheet(p));
      expect(back.x).toBeCloseTo(p.x);
      expect(back.y).toBeCloseTo(p.y);
      // The box's corners land inside the sheet as shown.
      for (const corner of [{ x: 10, y: 20 }, { x: 605, y: 862 }]) {
        const q = f.toSheet(corner);
        expect(q.x).toBeGreaterThanOrEqual(-1e-9);
        expect(q.y).toBeGreaterThanOrEqual(-1e-9);
        expect(q.x).toBeLessThanOrEqual(page.width + 1e-9);
        expect(q.y).toBeLessThanOrEqual(page.height + 1e-9);
      }
    }
  });

  it("moves and resizes to a typed box, on a rotated page too", () => {
    for (const rotate of [0, 90]) {
      const page: LayoutPage = { ...A4, width: rotate ? 842 : 595, height: rotate ? 595 : 842, rotate };
      const m = rect(72, 742, 144, 770);
      const from = layoutOf([m], page)!;
      const to = { x: from.x + 10, y: from.y + 5, width: from.width * 2, height: from.height };
      const moved = layoutOf([withLayout(m, page, from, to)], page)!;
      expect(moved.x).toBeCloseTo(to.x);
      expect(moved.y).toBeCloseTo(to.y);
      expect(moved.width).toBeCloseTo(to.width);
      expect(moved.height).toBeCloseTo(to.height);
    }
  });

  it("a note moves but keeps its size; nothing changes for the same box", () => {
    const note = markupSchema.parse({ id: "00000000-0000-7000-8000-000000000002", pageId: "doc:0", createdAt: "2026-12-09T00:00:00.000Z", style: DEFAULT_MARKUP_STYLE, type: "note", points: [{ x: 100, y: 100 }], text: "" });
    const box = layoutOf([note], A4)!;
    expect(resizable([note], box)).toEqual({ width: false, height: false });
    const m = rect(0, 0, 10, 10);
    const same = layoutOf([m], A4)!;
    expect(withLayout(m, A4, same, { ...same })).toBe(m);
  });
});
