import { describe, expect, it } from "vitest";

import { ringArea, squareRing, type LineSource } from "./square";

type Point = { x: number; y: number };

/** The closed polygon's edges as line segments. */
const walls = (...polys: Point[][]): LineSource => {
  const coords: number[] = [];
  for (const poly of polys) poly.forEach((p, i) => coords.push(p.x, p.y, poly[(i + 1) % poly.length].x, poly[(i + 1) % poly.length].y));
  return { coords, count: coords.length / 4 };
};
const near = (out: Point[], want: Point[]) => {
  expect(out).toHaveLength(want.length);
  // Same corners, in order, from any start.
  const start = out.findIndex((p) => Math.hypot(p.x - want[0].x, p.y - want[0].y) < 1e-6);
  expect(start).toBeGreaterThanOrEqual(0);
  want.forEach((w, i) => {
    const p = out[(start + i) % out.length];
    expect(p.x).toBeCloseTo(w.x, 6);
    expect(p.y).toBeCloseTo(w.y, 6);
  });
};

describe("a fill's traced outline onto the walls (founder 2026-12-11)", () => {
  const RECT = [
    { x: 100, y: 100 },
    { x: 300, y: 100 },
    { x: 300, y: 250 },
    { x: 100, y: 250 },
  ];

  it("a rectangle room: its four corners exactly, the traced wobble and extra corners gone", () => {
    const traced = [
      { x: 100.4, y: 99.6 },
      { x: 180, y: 99.9 },
      { x: 299.7, y: 100.3 },
      { x: 300.4, y: 170 },
      { x: 300.2, y: 249.6 },
      { x: 99.8, y: 250.5 },
    ];
    near(squareRing(traced, [walls(RECT)], 1.5), RECT);
  });

  it("a rhombus and a triangle: corners where their slanted walls meet", () => {
    const rhombus = [
      { x: 200, y: 100 },
      { x: 300, y: 175 },
      { x: 200, y: 250 },
      { x: 100, y: 175 },
    ];
    const tracedRhombus = [
      { x: 200.3, y: 101.1 },
      { x: 298.9, y: 175.2 },
      { x: 200.2, y: 248.8 },
      { x: 101.2, y: 174.6 },
    ];
    near(squareRing(tracedRhombus, [walls(rhombus)], 1.5), rhombus);
    const triangle = [
      { x: 100, y: 100 },
      { x: 300, y: 100 },
      { x: 200, y: 260 },
    ];
    const tracedTriangle = [
      { x: 101.6, y: 100.5 },
      { x: 298.2, y: 100.5 },
      { x: 200.1, y: 258.6 },
    ];
    near(squareRing(tracedTriangle, [walls(triangle)], 1.5), triangle);
  });

  it("a wall drawn in pieces still counts; a double wall's near line wins", () => {
    const pieces: LineSource = { coords: [100, 100, 160, 100, 170, 100, 240, 100, 250, 100, 300, 100, 300, 100, 300, 250, 300, 250, 100, 250, 100, 250, 100, 100], count: 6 };
    // The outer line of a double bottom wall 2.5 below the inner one.
    const outer: LineSource = { coords: [90, 97.5, 310, 97.5], count: 1 };
    const traced = [
      { x: 100.5, y: 100.6 },
      { x: 299.5, y: 100.6 },
      { x: 299.5, y: 249.4 },
      { x: 100.5, y: 249.4 },
    ];
    near(squareRing(traced, [pieces, outer], 1.5), RECT);
  });

  it("an edge with no wall beside it keeps its traced line", () => {
    // No right wall: the fill was brushed there.
    const open: LineSource = { coords: [100, 100, 300, 100, 300, 250, 100, 250, 100, 250, 100, 100], count: 3 };
    const traced = [
      { x: 100.5, y: 100.5 },
      { x: 280, y: 100.5 },
      { x: 280, y: 249.5 },
      { x: 100.5, y: 249.5 },
    ];
    near(squareRing(traced, [open], 1.5), [
      { x: 100, y: 100 },
      { x: 280, y: 100 },
      { x: 280, y: 250 },
      { x: 100, y: 250 },
    ]);
  });

  it("only the walls kept count; nothing changes without walls or when the result would not fit", () => {
    const traced = RECT.map((p) => ({ x: p.x + 0.5, y: p.y + 0.5 }));
    const none: LineSource = { ...walls(RECT), keep: () => false };
    expect(squareRing(traced, [none], 1.5)).toEqual(traced);
    expect(squareRing(traced, [], 1.5)).toEqual(traced);
    // Walls far from the outline (beyond the reach): kept as traced.
    expect(squareRing(traced, [walls(RECT.map((p) => ({ x: p.x * 1.2, y: p.y * 1.2 })))], 1.5)).toEqual(traced);
    expect(Math.abs(ringArea(RECT))).toBe(30000);
  });
});
