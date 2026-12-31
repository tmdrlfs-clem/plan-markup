/**
 * How site dimensions are drawn so they can be read and worked from on site (founder 2026-12-23): the
 * drawing is mostly printed on A3, so their figures are sized for that sheet, and each figure is put
 * where it is clear of the heads, the lines and the other figures. Page units. Pure.
 */
import { dimensionLine } from "@/core/markup/dimension";
import type { Point } from "@/core/markup/geometry";

/** The long side of an A3 sheet (points). */
const A3_LONG_PT = 1190.55;
/** A figure's size and line width on the A3 print (points). Founder 2026-12-30: smaller than the 7 it was, which stood over the plan. */
export const SITE_FONT_PT = 5;
const SITE_WIDTH_PT = 0.35;
/** The length of a site dimension's arrow heads, in its figure's size: short of the rim of the head they point at. */
const ARROW = 0.5;
export const siteArrow = (fontSize: number): number => fontSize * ARROW;

/** The size of site dimensions on a page of `width` by `height` points: on a sheet larger than A3 they are as much larger, so they read the same once it is printed on A3. */
export function siteSize(page: { width: number; height: number } | null | undefined): { fontSize: number; width: number } {
  const f = page ? Math.max(1, Math.max(page.width, page.height) / A3_LONG_PT) : 1;
  return { fontSize: SITE_FONT_PT * f, width: SITE_WIDTH_PT * f };
}

/** A dimension to caption: its three points, and its figure with its size and line width. `toWall`: its second point is on a wall. `fixed`: how far the designer moved its figure from the usual place. */
export type Captioned = { points: readonly [Point, Point, Point]; text: string; fontSize: number; width: number; toWall?: boolean; fixed?: Point };
type Box = { x0: number; y0: number; x1: number; y1: number };
type Line = { a: Point; b: Point; own: number };

/** An average character's width in a figure, of its size. */
const CHAR = 0.56;

/** A dimension's line, and where its figure usually goes: `base` its centre, `along` the way it reads, `up` off the line, `hw` and `hh` half its size, `lift` how far off the line its centre is. */
type Frame = { from: Point; to: Point; length: number; base: Point; along: Point; up: Point; hw: number; hh: number; lift: number };

/** As the canvas and the exported PDF place it: above the middle of the line, never upside down (`upright`: the page's turn, radians). */
function frameOf(d: Captioned, upright: number): Frame | null {
  const line = dimensionLine(d.points[0], d.points[1], d.points[2]);
  if (!line) return null;
  let t = Math.atan2(line.to.y - line.from.y, line.to.x - line.from.x) - upright;
  while (t > Math.PI / 2 + 1e-9) t -= Math.PI;
  while (t <= -Math.PI / 2 + 1e-9) t += Math.PI;
  t += upright;
  const along = { x: Math.cos(t), y: Math.sin(t) };
  const up = { x: -along.y, y: along.x };
  const hh = d.fontSize / 2;
  const lift = d.width / 2 + d.fontSize * 0.2 + hh;
  const mid = { x: (line.from.x + line.to.x) / 2, y: (line.from.y + line.to.y) / 2 };
  return {
    from: line.from,
    to: line.to,
    length: Math.hypot(line.to.x - line.from.x, line.to.y - line.from.y),
    base: { x: mid.x + up.x * lift, y: mid.y + up.y * lift },
    along,
    up,
    hw: (d.text.length * CHAR * d.fontSize) / 2 + d.fontSize * 0.1,
    hh,
    lift,
  };
}

const inFigure = (f: Frame, offset: Point | undefined, p: Point, slop: number): boolean => {
  const q = { x: p.x - f.base.x - (offset?.x ?? 0), y: p.y - f.base.y - (offset?.y ?? 0) };
  return Math.abs(q.x * f.along.x + q.y * f.along.y) <= f.hw + slop && Math.abs(q.x * f.up.x + q.y * f.up.y) <= f.hh + slop;
};

const toLine = (f: Frame, p: Point): number => {
  const dx = f.to.x - f.from.x;
  const dy = f.to.y - f.from.y;
  const t = Math.min(1, Math.max(0, ((p.x - f.from.x) * dx + (p.y - f.from.y) * dy) / (f.length * f.length || 1)));
  return Math.hypot(p.x - f.from.x - dx * t, p.y - f.from.y - dy * t);
};

/** Whether `p` is on the dimension's figure (moved by `offset`), or within `slop` of it and not of its line. */
export function onFigure(d: Captioned, offset: Point | undefined, p: Point, upright = 0, slop = 0): boolean {
  const f = frameOf(d, upright);
  return f !== null && (inFigure(f, offset, p, 0) || (inFigure(f, offset, p, slop) && toLine(f, p) > slop));
}

/**
 * A figure's offset kept with its line, so it stays with it when the line turns: `x` along it, the way
 * it reads, `y` up off it. `offset`: in page units along the page's axes.
 */
export function offsetOnLine(d: Captioned, offset: Point, upright = 0): Point {
  const f = frameOf(d, upright);
  return f ? { x: offset.x * f.along.x + offset.y * f.along.y, y: offset.x * f.up.x + offset.y * f.up.y } : { x: 0, y: 0 };
}

/** The other way round: an offset kept with the line, along the page's axes. */
export function offsetOnPage(d: Captioned, kept: Point, upright = 0): Point {
  const f = frameOf(d, upright);
  return f ? { x: f.along.x * kept.x + f.up.x * kept.y, y: f.along.y * kept.x + f.up.y * kept.y } : { x: 0, y: 0 };
}

/** How far `p` is from the dimension: 0 on its figure (moved by `offset`), else the distance to its line. */
export function distanceToDimension(d: Captioned, offset: Point | undefined, p: Point, upright = 0): number {
  const f = frameOf(d, upright);
  if (!f) return Infinity;
  return inFigure(f, offset, p, 0) ? 0 : toLine(f, p);
}
/** What a figure over one of these costs, and what leaving its usual place does (`past`: outside, through the wall: it reads as the next room's). */
const COST = { figure: 10, head: 6, line: 2.5, slide: 0.3, below: 0.5, outside: 0.8, second: 0.9, past: 2 };
/** What just touching a figure costs of its whole, and a head (its edge may be touched when there is hardly room). */
const TOUCH = { figure: 0.3, head: 0.1 };

const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

/** Whether the segment a→b passes through `box`. */
function crosses(a: Point, b: Point, box: Box): boolean {
  let t0 = 0;
  let t1 = 1;
  for (const [p, d, lo, hi] of [
    [a.x, b.x - a.x, box.x0, box.x1],
    [a.y, b.y - a.y, box.y0, box.y1],
  ]) {
    if (Math.abs(d) < 1e-9) {
      if (p <= lo || p >= hi) return false;
      continue;
    }
    const u = (lo - p) / d;
    const v = (hi - p) / d;
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
  }
  return t1 - t0 > 1e-9;
}

/** Things by the cells they touch, so a figure only looks at what is near it. */
class Cells<T> {
  private readonly cells = new Map<string, Set<T>>();
  constructor(private readonly size: number) {}
  private each(b: Box, f: (key: string) => void): void {
    for (let x = Math.floor(b.x0 / this.size); x <= Math.floor(b.x1 / this.size); x++)
      for (let y = Math.floor(b.y0 / this.size); y <= Math.floor(b.y1 / this.size); y++) f(`${x},${y}`);
  }
  add(b: Box, v: T): void {
    this.each(b, (k) => {
      const cell = this.cells.get(k);
      if (cell) cell.add(v);
      else this.cells.set(k, new Set([v]));
    });
  }
  delete(b: Box, v: T): void {
    this.each(b, (k) => this.cells.get(k)?.delete(v));
  }
  near(b: Box): Set<T> {
    const out = new Set<T>();
    this.each(b, (k) => this.cells.get(k)?.forEach((v) => out.add(v)));
    return out;
  }
}

/**
 * How far each figure moves from its usual place (above the middle of its line, as the page reads) to
 * be clear of the others, of `heads` and of `lines` (pipes). One the designer moved (`fixed`) stays
 * where it was put, and the others keep clear of it. `upright`: the page's turn (radians).
 */
export function placeFigures(dims: readonly Captioned[], heads: readonly Box[], lines: readonly { a: Point; b: Point }[] = [], upright = 0): Point[] {
  const out: Point[] = dims.map(() => ({ x: 0, y: 0 }));
  if (dims.length === 0) return out;
  const cell = 6 * Math.max(...dims.map((d) => d.fontSize));
  const headCells = new Cells<Box>(cell);
  for (const h of heads) headCells.add(h, h);
  const lineCells = new Cells<Line>(cell);
  // A long line is put in piece by piece, so it is not in every cell of its box.
  const addLine = (a: Point, b: Point, own: number) => {
    const line = { a, b, own };
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / cell));
    for (let i = 0; i < n; i++) {
      const p = { x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n };
      const q = { x: a.x + ((b.x - a.x) * (i + 1)) / n, y: a.y + ((b.y - a.y) * (i + 1)) / n };
      lineCells.add({ x0: Math.min(p.x, q.x), y0: Math.min(p.y, q.y), x1: Math.max(p.x, q.x), y1: Math.max(p.y, q.y) }, line);
    }
  };
  for (const l of lines) addLine(l.a, l.b, -1);

  type Place = { at: Point; cost: number };
  const work: { i: number; room: number; places: Place[]; base: Point; half: Point }[] = [];
  dims.forEach((d, i) => {
    const f = frameOf(d, upright);
    if (!f) return;
    addLine(f.from, f.to, i);
    const { fontSize: size } = d;
    const { along, up, hw, hh, lift, length, base } = f;
    const places: Place[] = [];
    // `u` along the line from its middle, `v` up from the usual height.
    const put = (u: number, v: number, cost: number) => places.push({ at: { x: along.x * u + up.x * v, y: along.y * u + up.y * v }, cost });
    const half = { x: Math.abs(along.x) * hw + Math.abs(up.x) * hh, y: Math.abs(along.y) * hw + Math.abs(up.y) * hh };
    if (d.fixed) {
      work.push({ i, room: -Infinity, places: [{ at: d.fixed, cost: 0 }], base, half });
      return;
    }
    const slide = Math.max(0, length / 2 - hw - size * 0.6);
    for (const [v, cost] of [[0, 0], [-2 * lift, COST.below], [size * 1.1, COST.second], [-2 * lift - size * 1.1, COST.below + COST.second]]) {
      put(0, v, cost);
      if (slide > 0) for (const f of [-1, -0.5, 0.5, 1]) put(f * slide, v, cost + COST.slide * Math.abs(f));
    }
    const end = length / 2 + hw + size * 0.5;
    // Which of the ends is at the wall: the line runs from the first point to the second.
    const wallEnd = d.toWall ? Math.sign((f.to.x - f.from.x) * along.x + (f.to.y - f.from.y) * along.y) : 0;
    for (const side of [1, -1]) put(side * end, -lift, side === wallEnd ? COST.past : COST.outside);
    work.push({ i, room: length - 2 * hw, places, base, half });
  });

  // The ones with the least room choose first; then each looks again with all the others in place.
  work.sort((a, b) => (a.room === b.room ? a.i - b.i : a.room - b.room));
  const figures = new Cells<Box>(cell);
  const placed = new Map<number, Box>();
  for (let pass = 0; pass < 2; pass++)
    for (const w of work) {
      const was = placed.get(w.i);
      if (was) figures.delete(was, was);
      let best = Infinity;
      let box: Box | null = null;
      for (const p of w.places) {
        if (p.cost >= best) continue;
        const x = w.base.x + p.at.x;
        const y = w.base.y + p.at.y;
        const b = { x0: x - w.half.x, y0: y - w.half.y, x1: x + w.half.x, y1: y + w.half.y };
        const area = 4 * w.half.x * w.half.y;
        let cost = p.cost;
        for (const f of figures.near(b)) if (overlap(b, f) > 0) cost += COST.figure * (TOUCH.figure + overlap(b, f) / area);
        for (const h of headCells.near(b)) if (overlap(b, h) > 0) cost += COST.head * (TOUCH.head + overlap(b, h) / area);
        for (const l of lineCells.near(b)) if (l.own !== w.i && crosses(l.a, l.b, b)) cost += COST.line;
        if (cost < best - 1e-9) {
          best = cost;
          box = b;
          out[w.i] = p.at;
        }
      }
      if (!box) continue;
      placed.set(w.i, box);
      figures.add(box, box);
    }
  return out;
}
