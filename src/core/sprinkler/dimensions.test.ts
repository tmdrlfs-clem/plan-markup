// Head dimensions: head-to-head and head-to-wall distances for setting out (founder request 2026-11-12).
import { describe, expect, it } from "vitest";

import { factorForRatio } from "@/core/calibration/calibration";
import { markupSchema } from "@/core/schema/markup";

import { BAD_DIMENSION_STYLE, HEAD_DIMENSION_STYLE, headDimensionSegments, headDimensions, openDimensionMarkups, openDimensions } from "./dimensions";
import { headMarkup, isHead, manualHead, pageScaleOf, type HeadMarkup } from "./heads";
import { isPipe, pipeWithHeads } from "./pipes";
import { NZS4541_V1, ruleFor } from "./rules/rules";
import { newZone } from "./zone";

const rect = (w: number, h: number, x = 0, y = 0) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];
const lengths = (segs: ReturnType<typeof headDimensionSegments>) => segs.map(([a, b]) => Math.round(Math.hypot(b.x - a.x, b.y - a.y))).sort((a, b) => a - b);
const grid = (xs: number[], ys: number[]) => ys.flatMap((y) => xs.map((x) => ({ x, y })));

describe("head dimensions", () => {
  it("a regular grid: one row's gaps and wall ends, the row spacing, and the outer rows to the wall", () => {
    const segs = headDimensionSegments(rect(9678, 6711), [], grid([1613, 4839, 8065], [1678, 5033]));
    // Row 1: 1613 | 3226 | 3226 | 1613; row 2 repeats it. Across: wall 1678, rows 3355, wall 1678.
    expect(lengths(segs)).toEqual([1613, 1613, 1678, 1678, 3226, 3226, 3355]);
  });

  it("rows that differ are each dimensioned", () => {
    const heads = [...grid([2000, 6000], [2000]), ...grid([1500, 4000, 6500], [5000])];
    const segs = headDimensionSegments(rect(8000, 7000), [], heads);
    expect(lengths(segs)).toEqual([1500, 1500, 2000, 2000, 2000, 2000, 2500, 2500, 3000, 4000]);
  });

  it("a rotated room gives the same figures", () => {
    const a = (25 * Math.PI) / 180;
    const turn = (p: { x: number; y: number }) => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a) + 20000, y: p.x * Math.sin(a) + p.y * Math.cos(a) + 5000 });
    const segs = headDimensionSegments(rect(9678, 6711).map(turn), [], grid([1613, 4839, 8065], [1678, 5033]).map(turn));
    expect(lengths(segs)).toEqual([1613, 1613, 1678, 1678, 3226, 3226, 3355]);
  });

  it("a column between two heads of a row: each head is dimensioned to it", () => {
    const col = rect(400, 400, 3800, 1800);
    const segs = headDimensionSegments(rect(8000, 4000), [col], grid([2000, 6000], [2000]));
    // wall 2000, head → column 1800, column ← head 1800, wall 2000; up 2000, down 2000.
    expect(lengths(segs)).toEqual([1800, 1800, 2000, 2000, 2000, 2000]);
  });

  it("one head: its four wall distances; no heads: nothing", () => {
    expect(lengths(headDimensionSegments(rect(4000, 3000), [], [{ x: 1500, y: 1000 }]))).toEqual([1000, 1500, 2000, 2500]);
    expect(headDimensionSegments(rect(4000, 3000), [], [])).toEqual([]);
  });

  it("makes valid dimension markups on the zone's page, and none without a calibration", () => {
    const k = factorForRatio(100);
    const cal = { xFactor: k, yFactor: k };
    const pt = (r: { x: number; y: number }[]) => r.map((p) => ({ x: p.x / k, y: p.y / k }));
    const zone = newZone({ id: "00000000-0000-7000-8000-0000000000d1", pageId: "doc:0", createdAt: "t", outer: pt(rect(9678, 6711)), holes: [] }, [], cal);
    const heads = grid([1613, 4839, 8065], [1678, 5033]).map((h, i) => headMarkup({ ...h, kind: "row" }, zone, pageScaleOf(cal), `00000000-0000-7000-8000-0000000001${i.toString().padStart(2, "0")}`, "t"));
    const dims = headDimensions(zone, heads, cal, 1, 500);
    expect(dims).toHaveLength(7);
    expect(new Set(dims.map((d) => d.id)).size).toBe(7);
    for (const d of dims) {
      expect(markupSchema.safeParse(d).success).toBe(true);
      expect(d.pageId).toBe("doc:0");
    }
    const mm = dims.map((d) => Math.round(Math.hypot(d.points[1].x - d.points[0].x, d.points[1].y - d.points[0].y) * k)).sort((a, b) => a - b);
    expect(mm).toEqual([1613, 1613, 1678, 1678, 3226, 3226, 3355]);
    expect(headDimensions(zone, heads, null)).toEqual([]);
  });
});

describe("dimensions of heads laid out by hand (founder 2026-12-22)", () => {
  const S = { x: 50, y: 50 };
  const PAGE = "doc:0";
  let n = 0;
  const newId = () => `00000000-0000-7000-8000-${(++n).toString(16).padStart(12, "0")}`;
  const ruleOf = (h: HeadMarkup) => (h.head.hazard ? ruleFor(NZS4541_V1, h.head.hazard) : null); // OH: at most 4 m apart, 12 m² a head
  const pipe = (x0: number, y0: number, x1: number, y1: number, spacing = 4000, first = 0) =>
    pipeWithHeads({ x: x0 / 50, y: y0 / 50 }, { x: x1 / 50, y: y1 / 50 }, PAGE, { spacing, first }, "OH", S, "t", [], newId);
  const head = (x: number, y: number, zoneId: string | null = null) => manualHead({ x, y }, PAGE, zoneId, "OH", S, newId(), "t");
  const dims = (all: ReturnType<typeof pipe>[number][], zones?: Set<string>) => openDimensions(all.filter(isPipe), all.filter(isHead), ruleOf, S, zones);
  const figures = (d: ReturnType<typeof dims>) => d.map((k) => `${Math.round(Math.hypot(k.b.x - k.a.x, k.b.y - k.a.y))}${k.bad ? "!" : ""}`);

  it("along a pipe: its start to the first head, head to head, the last head to its end", () => {
    expect(figures(dims(pipe(0, 0, 10000, 0, 4000, 1500)))).toEqual(["4000", "4000", "1500", "500"]);
    expect(figures(dims(pipe(0, 0, 8000, 0)))).toEqual(["4000", "4000"]);
  });

  it("over the maximum or under the minimum spacing is bad", () => {
    expect(figures(dims(pipe(0, 0, 9000, 0, 4500)))).toEqual(["4500!", "4500!"]);
    expect(figures(dims(pipe(0, 0, 3000, 0, 1500)))).toEqual(["1500!", "1500!"]);
  });

  it("pipe to pipe: the nearest on either side, once, by the area a head may cover", () => {
    // Heads 4 m apart: 12 m² a head allows 3 m between the pipes.
    expect(figures(dims([...pipe(0, 0, 8000, 0), ...pipe(0, 3000, 8000, 3000)]))).toEqual(["4000", "4000", "4000", "4000", "3000"]);
    expect(figures(dims([...pipe(0, 0, 8000, 0), ...pipe(8000, 3500, 0, 3500)])).slice(-1)).toEqual(["3500!"]);
    // Heads 3 m apart allow 4 m.
    expect(figures(dims([...pipe(0, 0, 9000, 0, 3000), ...pipe(0, 4000, 9000, 4000, 3000)])).slice(-1)).toEqual(["4000"]);
    // Three in a row: two distances, not the outer pair's.
    const three = dims([...pipe(0, 0, 4000, 0), ...pipe(0, 3000, 4000, 3000), ...pipe(0, 6000, 4000, 6000)]);
    expect(figures(three.filter((d) => d.pipes.length === 2))).toEqual(["3000", "3000"]);
    // A long pipe with two short ones beside it, end to end: both are measured.
    const beside = dims([...pipe(0, 0, 20000, 0), ...pipe(0, 3000, 8000, 3000), ...pipe(12000, 2500, 20000, 2500)]);
    expect(figures(beside.filter((d) => d.pipes.length === 2)).sort()).toEqual(["2500", "3000"]);
    // Across each other, or far apart: none.
    expect(dims([...pipe(0, 0, 8000, 0), ...pipe(4000, -4000, 4000, 4000)]).filter((d) => d.pipes.length === 2)).toEqual([]);
    expect(dims([...pipe(0, 0, 8000, 0), ...pipe(0, 9000, 8000, 9000)]).filter((d) => d.pipes.length === 2)).toEqual([]);
  });

  it("heads on their own: to the next in line across and up, a repeated figure once, a bad one always", () => {
    const grid4 = [head(0, 0), head(3500, 0), head(0, 3000), head(3500, 3000)];
    expect(figures(dims(grid4)).sort()).toEqual(["3000", "3500"]);
    expect(figures(dims([head(0, 0), head(5000, 0), head(0, 3000), head(5000, 3000)])).sort()).toEqual(["3000", "5000!", "5000!"]);
    expect(figures(dims([head(0, 0), head(3500, 800)]))).toEqual([]); // not in line
    expect(figures(dims([head(0, 0), head(7000, 0)]))).toEqual([]); // not neighbours
  });

  it("heads that share a zone are left to the zone's own dimensions; a deleted zone's are not", () => {
    const z = "00000000-0000-7000-8000-0000000000f1";
    const inZone = [head(0, 0, z), head(3500, 0, z)];
    expect(dims(inZone, new Set([z]))).toEqual([]);
    expect(figures(dims(inZone))).toEqual(["3500"]);
    const [p, ...on] = pipe(0, 0, 8000, 0);
    const placed = on.map((h) => ({ ...h, head: { ...(h as HeadMarkup).head, zoneId: z } })) as HeadMarkup[];
    expect(dims([p, ...placed], new Set([z]))).toEqual([]);
  });

  it("are valid dimension markups, a bad one in red, a pipe's clear of its heads", () => {
    const found = openDimensionMarkups(dims(pipe(0, 0, 4500, 0, 4500)), PAGE, S, 1);
    expect(found).toHaveLength(1);
    expect(markupSchema.safeParse({ ...found[0], createdAt: "2026-12-23T00:00:00.000Z" }).success).toBe(true);
    expect(found[0].style).toEqual({ ...BAD_DIMENSION_STYLE, fontSize: 90 * 0.09 });
    expect(found[0].points[2].y).toBeGreaterThan(0);
    expect(openDimensionMarkups(dims(pipe(0, 0, 4000, 0)), PAGE, S, 1)[0].style).toMatchObject({ color: HEAD_DIMENSION_STYLE.color, fontSize: 80 * 0.09 });
  });
});
