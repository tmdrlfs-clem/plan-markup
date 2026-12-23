import { describe, expect, it } from "vitest";

import { directionOf, lineStops, wallAhead, wallLines, wallsRound, type Linework } from "./walls";

const ONE = { x: 1, y: 1 };
type L = [number, number, number, number, number?];
/** Lines in mm (page points of a 1:1 scale); the fifth figure is the line style. */
const work = (...lines: L[]): Linework => ({ coords: lines.flatMap((l) => l.slice(0, 4) as number[]), count: lines.length, styles: lines.map((l) => l[4] ?? 0) });
const RIGHT = { x: 1, y: 0 };
const at = { x: 0, y: 0 };
const ahead = (w: Linework, mask: number[] | null = null) => wallAhead(wallLines(w, [at], 6000, ONE, mask), at, RIGHT, 6000);

describe("wallAhead", () => {
  it("finds the near face of two long lines a wall's thickness apart, past single lines and furniture", () => {
    expect(ahead(work([1000, -3000, 1000, 3000], [2000, -3000, 2000, 3000], [2100, -3000, 2100, 3000]))).toBe(2000);
    // Too short, too far apart, of another line style: not a wall.
    expect(ahead(work([1500, -200, 1500, 200], [1600, -200, 1600, 200]))).toBeNull();
    expect(ahead(work([2000, -3000, 2000, 3000], [2600, -3000, 2600, 3000]))).toBeNull();
    expect(ahead(work([2000, -3000, 2000, 3000, 0], [2100, -3000, 2100, 3000, 1]))).toBeNull();
  });

  it("is not stopped by hatching or a grid (evenly spaced lines)", () => {
    const hatch = Array.from({ length: 12 }, (_, i): L => [500 + 120 * i, -3000, 500 + 120 * i, 3000, 5]);
    expect(ahead(work(...hatch, [3000, -3000, 3000, 3000], [3090, -3000, 3090, 3000]))).toBe(3000);
  });

  it("is not stopped by a closed box: the frame round a tag's text, a light 1200 by 300", () => {
    const box = (x: number, w: number, h: number, t = 0): L[] => [
      [x, -h / 2, x, h / 2, t],
      [x, h / 2, x + w, h / 2, t],
      [x + w, h / 2, x + w, -h / 2, t],
      [x + w, -h / 2, x, -h / 2, t],
    ];
    const wall: L[] = [[3000, -3000, 3000, 3000], [3100, -3000, 3100, 3000]];
    expect(ahead(work(...box(1000, 290, 1140), ...box(2000, 300, 1200), ...wall))).toBe(3000);
    // A long thin one is a piece of wall between two doors; one open at an end is two lines of a wall.
    expect(ahead(work(...box(1000, 100, 1500), ...wall))).toBe(1000);
    expect(ahead(work(...box(1000, 290, 1140).slice(0, 3), ...wall))).toBe(1000);
  });

  it("with walls picked, stops at the first line of theirs, single or short", () => {
    const w = work([1000, -3000, 1000, 3000, 0], [1080, -3000, 1080, 3000, 0], [2500, -150, 2500, 150, 1]);
    expect(ahead(w)).toBe(1000);
    expect(ahead(w, [0, 1])).toBe(2500);
  });

  it("only within reach, and only lines about square to the way", () => {
    expect(ahead(work([7000, -3000, 7000, 3000], [7100, -3000, 7100, 3000]))).toBeNull();
    expect(ahead(work([1000, -3000, 4000, 3000], [1100, -3000, 4100, 3000]))).toBeNull();
  });
});

describe("wallsRound", () => {
  const turn = (a: number, x: number, y: number) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
  /** A room 6 by 4 m with double walls round the origin, turned by `a`. */
  const room = (a: number) => {
    const faces: L[] = [];
    for (const o of [0, 100])
      for (const [x0, y0, x1, y1] of [
        [-2000 - o, -3000, -2000 - o, 3000],
        [4000 + o, -3000, 4000 + o, 3000],
        [-3000, -1500 - o, 5000, -1500 - o],
        [-3000, 2500 + o, 5000, 2500 + o],
      ])
        faces.push([...turn(a, x0, y0), ...turn(a, x1, y1)] as L);
    return work(...faces);
  };

  it("finds the four walls of a room, square to the page or turned", () => {
    for (const a of [0, Math.PI / 4, 0.3]) {
      const round = wallsRound(wallLines(room(a), [at], 6000, ONE), at, 6000);
      expect(round.axis).toBeCloseTo(a, 2);
      expect(round.d.map((d) => Math.round(d!))).toEqual([4000, 2500, 2000, 1500]);
      const p = directionOf(round.axis, 1);
      expect(Math.hypot(p.x, p.y)).toBeCloseTo(1);
    }
  });

  it("none where there are none", () => {
    expect(wallsRound(wallLines(work(), [at], 6000, ONE), at, 6000, 0.2)).toEqual({ axis: 0.2, d: [null, null, null, null] });
  });
});

it("lineStops: every line across, both ways", () => {
  const stops = lineStops(work([1000, -3000, 1000, 3000], [-700, -200, -700, 200], [500, -20, 500, 20], [0, 100, 3000, 100]), at, RIGHT, 5000, ONE);
  expect(stops.sort((a, b) => a - b)).toEqual([-700, 1000]);
});
