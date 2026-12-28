import { describe, expect, it } from "vitest";

import { LINE, directionOf, lineKinds, lineStops, openTo, wallAhead, wallBetween, wallLines, wallsRound, type Linework } from "./walls";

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

  it("is not stopped by two layers of a wall counted as hatching, nor by a dimension line drawn along a wall", () => {
    // A lined wall: three lines, not evenly spaced.
    expect(ahead(work([2000, -3000, 2000, 3000], [2135, -3000, 2135, 3000], [2235, -3000, 2235, 3000]))).toBe(2000);
    // Three just so are a grid.
    expect(ahead(work([2000, -3000, 2000, 3000], [2100, -3000, 2100, 3000], [2200, -3000, 2200, 3000]))).toBeNull();
    // Style 1 draws a dimension at 1700 and the glass at 2010; the wall of style 0 is 2000 to 2120.
    expect(ahead(work([1700, -500, 1700, 500, 1], [2010, -500, 2010, 500, 1], [2000, -3000, 2000, 3000], [2120, -3000, 2120, 3000]))).toBe(2000);
    // A wall inside a wall's own lining stays the outer one's.
    expect(ahead(work([1900, -500, 1900, 500, 1], [2200, -500, 2200, 500, 1], [2000, -3000, 2000, 3000], [2120, -3000, 2120, 3000]))).toBe(1900);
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

/** A closed box, corner to corner. */
const rect = (x0: number, y0: number, x1: number, y1: number, t: number): L[] => [
  [x0, y0, x1, y0, t],
  [x1, y0, x1, y1, t],
  [x1, y1, x0, y1, t],
  [x0, y1, x0, y0, t],
];
/** A room 12 by 9 m round the origin, its walls 100 thick, in style 0. */
const ROOM = [...rect(-6000, -4500, 6000, 4500, 0), ...rect(-6100, -4600, 6100, 4600, 0)];

describe("lineKinds (founder review 2026-12-24: distances stopped at diffusers and grilles)", () => {
  /** A slot diffuser 2600 by 100, of its own style, standing free before the wall. */
  const diffuser = rect(5200, -1300, 5300, 1300, 1);

  it("tells a symbol standing on its own from walls that run on, and measures past it", () => {
    const w = work(...ROOM, ...diffuser);
    const kinds = lineKinds(w, ONE)!;
    expect([...kinds.slice(0, 8)]).toEqual(Array(8).fill(LINE.wall));
    expect([...kinds.slice(8)]).toEqual(Array(4).fill(LINE.symbol));
    expect(ahead(w)).toBe(6000);
    // Worked out once for a page.
    expect(lineKinds(w, ONE)).toBe(kinds);
  });

  it("a piece of wall standing free is still a wall, in the style the walls are drawn in", () => {
    expect(ahead(work(...ROOM, ...rect(3000, -1300, 3100, 1300, 0)))).toBe(3000);
  });

  it("a wall that meets another between its corners is one with it, whatever its style draws besides", () => {
    // Two faces from wall to wall in style 2, which also draws free symbols; their ends stop on a long line of style 2.
    const partition: L[] = [[3000, -4500, 3000, 4500, 2], [3100, -4500, 3100, 4500, 2], [2000, 4500, 5000, 4500, 2], [2000, -4500, 5000, -4500, 2]];
    expect(ahead(work(...ROOM, ...partition, ...rect(500, 500, 1300, 1300, 2)))).toBe(3000);
  });

  it("two lines on their own far apart are no wall: a dimension and a table edge", () => {
    expect(ahead(work(...ROOM, [2000, -800, 2000, 800, 3], [2400, -800, 2400, 800, 3]))).toBe(6000);
    // Near each other they may be.
    expect(ahead(work(...ROOM, [2000, -800, 2000, 800, 3], [2120, -800, 2120, 800, 3]))).toBe(2000);
  });

  it("with no walls that join up, nothing is told apart", () => {
    const w = work([2000, -3000, 2000, 3000], [2100, -3000, 2100, 3000], ...rect(1000, -1300, 1100, 1300, 1));
    expect(lineKinds(w, ONE)).toBeNull();
    expect(ahead(w)).toBe(1000);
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

  it("is square to the walls when the pipe is drawn a little off, and never takes the slant of a wall it does not meet square", () => {
    const w = wallLines(work(...ROOM), [at], 20_000, ONE);
    const off = wallsRound(w, at, 20_000, (0.9 * Math.PI) / 180);
    expect(off.axis).toBeCloseTo(0, 6);
    expect(off.d.map((d) => Math.round(d!))).toEqual([6000, 4500, 6000, 4500]);
    // Lines at 8 degrees near the head (furniture): their way meets the walls at a slant.
    const t = (8 * Math.PI) / 180;
    const desk = Array.from({ length: 6 }, (_, i): L => [-1500 * Math.cos(t), 200 + 700 * i, 1500 * Math.cos(t), 200 + 700 * i + 3000 * Math.sin(t), 4]);
    expect(wallsRound(wallLines(work(...ROOM, ...desk), [at], 20_000, ONE), at, 20_000).axis).toBeCloseTo(0, 6);
  });

  it("none where there are none", () => {
    expect(wallsRound(wallLines(work(), [at], 6000, ONE), at, 6000, 0.2)).toEqual({ axis: 0.2, d: [null, null, null, null] });
  });
});

it("lineStops: every line across, both ways", () => {
  const stops = lineStops(work([1000, -3000, 1000, 3000], [-700, -200, -700, 200], [500, -20, 500, 20], [0, 100, 3000, 100]), at, RIGHT, 5000, ONE);
  expect(stops.sort((a, b) => a - b)).toEqual([-700, 1000]);
});

describe("wallBetween", () => {
  const found = wallLines(work([2000, -3000, 2000, 3000], [2100, -3000, 2100, 3000], [5000, -3000, 5000, 3000]), [at], 8000, ONE);
  it("is true of two places either side of a wall, not of two in one room or either side of a single line", () => {
    expect(wallBetween(found, { x: 500, y: 0 }, { x: 3500, y: 0 })).toBe(true);
    expect(wallBetween(found, { x: 3500, y: 0 }, { x: 500, y: 0 })).toBe(true);
    expect(wallBetween(found, { x: 500, y: 0 }, { x: 1500, y: 0 })).toBe(false);
    expect(wallBetween(found, { x: 3500, y: 0 }, { x: 6500, y: 0 })).toBe(false);
    expect(wallBetween(found, { x: 500, y: 0 }, { x: 500, y: 0 })).toBe(false);
  });

  it("is true through a doorway, not along a passage", () => {
    // A wall across, open from -400 to 400; then from -1200 to 1200.
    const gap = (g: number) => wallLines(work(...[2000, 2100].flatMap((x): L[] => [[x, -4000, x, -g], [x, g, x, 4000]])), [at], 8000, ONE);
    expect(wallBetween(gap(400), at, { x: 4000, y: 0 })).toBe(true);
    expect(wallBetween(gap(1200), at, { x: 4000, y: 0 })).toBe(false);
  });
});

// Founder review 2026-12-24: from a lift lobby, a distance ran through the lift shafts to a room behind them.
describe("openTo", () => {
  /** A building's walls (style 0, filled), a wall 9 m to the right, and on the way to it a riser's wall 440 long. */
  const building = rect(-12000, -12000, 12000, 12000, 0);
  const inner = rect(-11900, -11900, 11900, 11900, 0);
  const far: L[] = [[9000, -3000, 9000, 3000], [9100, -3000, 9100, 3000]];
  const riser = rect(4000, -220, 4135, 220, 0);
  const found = (lines: L[], keys: string[]) => wallLines({ ...work(...lines), styleKeys: keys }, [at], 12000, ONE);
  it("is not true through a short solid piece of wall, though nothing is measured to one", () => {
    const solid = found([...building, ...inner, ...far, ...riser], ["fill #808080"]);
    expect(wallAhead(solid, at, RIGHT, 12000)).toBe(9000);
    expect(openTo(solid, at, RIGHT, 9000)).toBe(false);
    expect(openTo(found([...building, ...inner, ...far], ["fill #808080"]), at, RIGHT, 9000)).toBe(true);
    // Drawn, not filled, it may be furniture; one at the wall itself is a column there.
    expect(openTo(found([...building, ...inner, ...far, ...riser], ["#000000/0.25"]), at, RIGHT, 9000)).toBe(true);
    expect(openTo(found([...building, ...inner, ...far, ...rect(8600, -220, 8735, 220, 0)], ["fill #808080"]), at, RIGHT, 9000)).toBe(true);
  });
});
