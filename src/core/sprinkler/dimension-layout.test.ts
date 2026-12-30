import { describe, expect, it } from "vitest";

import { distanceToDimension, offsetOnLine, offsetOnPage, onFigure, placeFigures, siteSize, type Captioned } from "./dimension-layout";

const dim = (ax: number, ay: number, bx: number, by: number, text = "3600", fontSize = 10): Captioned => ({ points: [{ x: ax, y: ay }, { x: bx, y: by }, { x: (ax + bx) / 2, y: (ay + by) / 2 }], text, fontSize, width: 0.5 });
const box = (x: number, y: number, r: number) => ({ x0: x - r, y0: y - r, x1: x + r, y1: y + r });
/** The box a figure of `d` takes, moved by `o` (a level or upright line). */
const taken = (d: Captioned, o: { x: number; y: number }) => {
  const [a, b] = d.points;
  const level = Math.abs(b.x - a.x) > Math.abs(b.y - a.y);
  const w = (d.text.length * 0.56 * d.fontSize) / 2;
  const h = d.fontSize / 2;
  const lift = d.width / 2 + d.fontSize * 0.7;
  const c = { x: (a.x + b.x) / 2 + (level ? 0 : -lift) + o.x, y: (a.y + b.y) / 2 + (level ? lift : 0) + o.y };
  return level ? { x0: c.x - w, y0: c.y - h, x1: c.x + w, y1: c.y + h } : { x0: c.x - h, y0: c.y - w, x1: c.x + h, y1: c.y + w };
};
const meet = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

describe("site dimension figures (founder 2026-12-23: read on an A3 print)", () => {
  it("are as large on a larger sheet as it takes to read the same on A3", () => {
    expect(siteSize({ width: 1190.55, height: 841.89 }).fontSize).toBeCloseTo(5);
    expect(siteSize({ width: 1683.78, height: 2383.94 }).fontSize).toBeCloseTo(10, 1);
    expect(siteSize({ width: 595, height: 842 }).fontSize).toBeCloseTo(5);
    expect(siteSize(null).fontSize).toBeCloseTo(5);
  });

  it("stay above the middle of their line when nothing is there", () => {
    expect(placeFigures([dim(0, 0, 100, 0), dim(0, 200, 0, 300)], [])).toEqual([{ x: 0, y: 0 }, { x: 0, y: 0 }]);
  });

  it("move clear of a head, of a line and of each other", () => {
    const d = dim(0, 0, 100, 0);
    const head = box(50, 8, 6);
    expect(meet(taken(d, placeFigures([d], [head])[0]), head)).toBe(false);

    const across = { a: { x: 50, y: -100 }, b: { x: 50, y: 100 } };
    const past = taken(d, placeFigures([d], [], [across])[0]);
    expect(past.x0 > 50 || past.x1 < 50).toBe(true);

    // Five short figures in a row, each too long for its own gap.
    const row = Array.from({ length: 5 }, (_, i) => dim(i * 14, 0, (i + 1) * 14, 0));
    const placed = placeFigures(row, []).map((o, i) => taken(row[i], o));
    const clashes = placed.flatMap((a, i) => placed.slice(i + 1).filter((b) => meet(a, b)));
    expect(clashes).toHaveLength(0);
  });

  it("stay in their own room: a figure too long for its line does not go past the wall (founder review 2026-12-24)", () => {
    // From the head at 0 to the wall at 24, with hardly room for the figure over it; free past the wall.
    const d = { ...dim(0, 0, 24, 0), toWall: true };
    const near = { x0: -40, y0: -4, x1: 4, y1: 4 };
    for (const [line, head] of [[d, near], [{ ...dim(0, 0, -24, 0), toWall: true }, { x0: -4, y0: -4, x1: 40, y1: 4 }]] as const) {
      const at = taken(line, placeFigures([line], [head])[0]);
      expect(Math.abs((at.x0 + at.x1) / 2)).toBeLessThanOrEqual(24);
    }
  });

  it("one the designer moved stays where it was put, over a head too, and the others keep clear of it (founder 2026-12-30)", () => {
    const moved = { ...dim(0, 0, 100, 0), fixed: { x: 0, y: 20 } };
    const row = dim(0, 20, 100, 20);
    const places = placeFigures([row, moved], [box(50, 27, 6)]);
    expect(places[1]).toEqual({ x: 0, y: 20 });
    expect(meet(taken(row, places[0]), taken(moved, places[1]))).toBe(false);
    expect(placeFigures([{ ...dim(0, 0, 100, 0), fixed: { x: 0, y: 0 } }], [box(50, 7, 6)])).toEqual([{ x: 0, y: 0 }]);
  });

  it("an offset kept with the line reads the same on a level line, one up the page and a turned page", () => {
    const up = (d: Captioned, upright = 0) => offsetOnPage(d, { x: 0, y: 12 }, upright);
    const near = (p: { x: number; y: number }, x: number, y: number) => {
      expect(p.x).toBeCloseTo(x);
      expect(p.y).toBeCloseTo(y);
    };
    near(up(dim(0, 0, 100, 0)), 0, 12);
    near(up(dim(100, 0, 0, 0)), 0, 12); // whichever way it was measured
    near(up(dim(0, 0, 0, 100)), -12, 0); // read from the right: up is to the left
    near(up(dim(0, 0, 100, 0), Math.PI), 0, -12); // the page upside down: up is the other way
    for (const [d, upright] of [[dim(0, 0, 100, 0), 0], [dim(3, 4, 20, 90), 0], [dim(0, 0, 0, 100), Math.PI / 2]] as const) {
      const back = offsetOnPage(d, offsetOnLine(d, { x: 7, y: -5 }, upright), upright);
      near(back, 7, -5);
    }
  });

  it("are picked on the figure where it was moved to, or on the line", () => {
    const d = dim(0, 0, 100, 0);
    expect(distanceToDimension(d, undefined, { x: 50, y: 7 })).toBe(0);
    expect(distanceToDimension(d, { x: 0, y: 40 }, { x: 50, y: 47 })).toBe(0);
    expect(distanceToDimension(d, { x: 0, y: 40 }, { x: 10, y: 3 })).toBeCloseTo(3);
    expect(onFigure(d, { x: 0, y: 40 }, { x: 50, y: 47 })).toBe(true);
    expect(onFigure(d, { x: 0, y: 40 }, { x: 50, y: 7 })).toBe(false);
    expect([0, 2].map((slop) => onFigure(d, undefined, { x: 50, y: 13.5 }, 0, slop))).toEqual([false, true]);
    // Near enough to its line, it is the line that is pressed on.
    expect(onFigure(d, undefined, { x: 50, y: 0.5 }, 0, 2)).toBe(false);
  });

  it("are quick for a whole floor", () => {
    const many = Array.from({ length: 600 }, (_, i) => dim((i % 30) * 60, Math.floor(i / 30) * 60, (i % 30) * 60 + 55, Math.floor(i / 30) * 60));
    const heads = many.map((d) => box(d.points[0].x, d.points[0].y, 4));
    const t = performance.now();
    placeFigures(many, heads);
    expect(performance.now() - t).toBeLessThan(1000);
  });
});
