import { readFileSync } from "node:fs";
import path from "node:path";
import { AnnotationMode, OPS, getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";

import { DEFAULT_MARKUP_STYLE, markupSchema } from "@/core/schema/markup";

import { captureMarkups, capturePaths, clipPolygon, clipPolyline, hexOf, textInBox, type Box, type CaptureOps } from "./capture";

const FIXTURE = path.join(__dirname, "..", "..", "..", "fixtures", "pdf", "snap.pdf");

async function capture(box: Box) {
  const task = getDocument({ data: new Uint8Array(readFileSync(FIXTURE)), verbosity: 0 });
  try {
    const page = await (await task.promise).getPage(1);
    const list = await page.getOperatorList({ annotationMode: AnnotationMode.DISABLE });
    return capturePaths(list.fnArray, list.argsArray, OPS as unknown as CaptureOps, box);
  } finally {
    await task.destroy();
  }
}

let n = 0;
const uuid = () => `00000000-0000-7000-8000-${String(++n).padStart(12, "0")}`;

describe("Capture (founder 2026-11-24): the sheet's own linework inside a box, as markups", () => {
  it("a box around the rectangle captures it whole as a polygon, in its own colour and width", async () => {
    const { paths, truncated } = await capture({ x0: 90, y0: 90, x1: 310, y1: 260 });
    expect(truncated).toBe(false);
    const rect = paths.find((p) => p.closed && p.points.length === 4);
    expect(rect).toBeDefined();
    expect(rect!.stroke).toMatch(/^#[0-9a-f]{6}$/);
    expect(rect!.width).toBeGreaterThan(0);
    const xs = rect!.points.map((p) => p.x).sort((a, b) => a - b);
    expect(xs[0]).toBeCloseTo(100, 3);
    expect(xs[3]).toBeCloseTo(300, 3);
  });

  it("a box over part of a line cuts it at the box's edge; nothing outside comes", async () => {
    const box = { x0: 150, y0: 50, x1: 200, y1: 150 };
    const { paths } = await capture(box);
    expect(paths.length).toBeGreaterThan(0);
    for (const p of paths) for (const q of p.points) {
      expect(q.x).toBeGreaterThanOrEqual(box.x0 - 1e-6);
      expect(q.x).toBeLessThanOrEqual(box.x1 + 1e-6);
      expect(q.y).toBeGreaterThanOrEqual(box.y0 - 1e-6);
      expect(q.y).toBeLessThanOrEqual(box.y1 + 1e-6);
    }
    // The rectangle's bottom edge (y 100) from x 150 to 200.
    expect(paths.some((p) => !p.closed && p.points.length === 2 && p.points.every((q) => Math.abs(q.y - 100) < 1e-6))).toBe(true);
  });

  it("an empty part of the sheet captures nothing (the image fallback's case)", async () => {
    expect((await capture({ x0: 5, y0: 5, x1: 20, y1: 20 })).paths).toEqual([]);
  });

  it("the circle comes as one closed ring of short pieces", async () => {
    const { paths } = await capture({ x0: 640, y0: 140, x1: 760, y1: 260 });
    const ring = paths.find((p) => p.closed && p.points.length > 8);
    expect(ring).toBeDefined();
    for (const q of ring!.points) expect(Math.abs(Math.hypot(q.x - 700, q.y - 200) - 50)).toBeLessThan(0.2);
  });

  it("the markups: valid, one group, the subject Capture; lines, polylines, polygons and typewriter text", async () => {
    const { paths } = await capture({ x0: 90, y0: 90, x1: 310, y1: 260 });
    const texts = [{ str: " ROOM 1 ", fontSize: 10, quad: [{ x: 120, y: 120 }, { x: 160, y: 120 }, { x: 160, y: 130 }, { x: 120, y: 130 }] as const }];
    const markups = captureMarkups({ paths, texts, pageId: "doc:0", style: DEFAULT_MARKUP_STYLE, now: "2026-11-24T00:00:00Z", uuid });
    expect(markups.length).toBe(paths.length + 1);
    for (const m of markups) expect(markupSchema.safeParse(m).success, JSON.stringify(m)).toBe(true);
    expect(new Set(markups.map((m) => m.groupId)).size).toBe(1);
    expect(markups[0].groupId).toBeDefined();
    expect(markups.every((m) => m.subject === "Capture")).toBe(true);
    const text = markups.find((m) => m.type === "typewriter")!;
    expect(text).toMatchObject({ text: "ROOM 1", style: { fontSize: 10, color: "#000000" } });
    expect(text.points[0]).toEqual({ x: 120, y: 130 });
  });

  it("a single captured line is not grouped", () => {
    const markups = captureMarkups({ paths: [{ points: [{ x: 0, y: 0 }, { x: 10, y: 0 }], closed: false, stroke: "#ff0000", fill: null, width: 0.5 }], texts: [], pageId: "doc:0", style: DEFAULT_MARKUP_STYLE, now: "x", uuid });
    expect(markups).toHaveLength(1);
    expect(markups[0]).toMatchObject({ type: "line", style: { color: "#ff0000", width: 0.5 } });
    expect(markups[0].groupId).toBeUndefined();
  });

  it("a filled shape becomes a filled polygon, clipped to the box", () => {
    const markups = captureMarkups({ paths: [{ points: clipPolygon([{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 20 }], { x0: 10, y0: -5, x1: 30, y1: 30 }), closed: true, stroke: null, fill: "#00ff00", width: 1 }], texts: [], pageId: "doc:0", style: DEFAULT_MARKUP_STYLE, now: "x", uuid });
    expect(markups[0]).toMatchObject({ type: "polygon", style: { fill: "#00ff00", color: "#00ff00" } });
    expect(Math.min(...markups[0].points.map((p) => p.x))).toBeCloseTo(10, 6);
  });
});

describe("clipping", () => {
  const box = { x0: 0, y0: 0, x1: 10, y1: 10 };
  it("a polyline crossing the box in and out twice gives two pieces", () => {
    const pieces = clipPolyline([{ x: -5, y: 2 }, { x: 15, y: 2 }, { x: 15, y: 8 }, { x: -5, y: 8 }], false, box);
    expect(pieces).toHaveLength(2);
    expect(pieces[0].points).toEqual([{ x: 0, y: 2 }, { x: 10, y: 2 }]);
  });
  it("a closed ring cut open keeps its run through the start as one piece", () => {
    const pieces = clipPolyline([{ x: 5, y: 5 }, { x: 20, y: 5 }, { x: 20, y: 6 }, { x: 5, y: 6 }], true, box);
    expect(pieces).toHaveLength(1);
    expect(pieces[0].points).toEqual([{ x: 10, y: 6 }, { x: 5, y: 6 }, { x: 5, y: 5 }, { x: 10, y: 5 }]);
  });
  it("colours, and text by its centre", () => {
    expect(hexOf("#FF8800")).toBe("#ff8800");
    expect(hexOf([255, 0, 16])).toBe("#ff0010");
    expect(hexOf(null)).toBeNull();
    const quad = [{ x: 1, y: 1 }, { x: 4, y: 1 }, { x: 4, y: 2 }, { x: 1, y: 2 }] as const;
    expect(textInBox({ str: "A", fontSize: 1, quad }, box)).toBe(true);
    expect(textInBox({ str: " ", fontSize: 1, quad }, box)).toBe(false);
  });
});
