/**
 * Finding the walls round a head in the drawing's own lines (founder 2026-12-23), so its distance to
 * them can be shown without outlining a room. A drawing's lines are not named: a ceiling grid, hatching
 * and furniture are lines too. When the designer has shown which lines are walls (Dynamic fill's
 * Alt+click) only those count. Otherwise a wall is taken to be
 * two long lines side by side, a wall's thickness apart: its two faces, drawn or the edges of a filled
 * shape. The frame round a tag's text and a long light are closed boxes, not walls. It is a proposal; the designer drags an end that is wrong. Lengths mm. Framework-free.
 */
import type { Point } from "@/core/markup/geometry";

/** The drawing's lines on a page: x1, y1, x2, y2 per segment in page points; `styles`: each one's line style. */
export type Linework = { coords: ArrayLike<number>; count: number; styles?: ArrayLike<number> };
/** mm per page point along x and y. */
type Scale = { x: number; y: number };

/** A line shorter than this (mm) is no wall. */
const MIN_WALL_LINE = 700;
/** Picked walls: any piece this long (mm) counts (a wall is cut up by doors and columns). */
const MIN_PICKED_LINE = 100;
/** The faces of a wall are this far apart (mm). */
const THICKNESS = { min: 50, max: 450 } as const;
/** A closed box no longer than this many times its width is a tag's frame, a light or a grille, not a piece of wall. */
const BOX = 6;
/** The corners of a box meet within this (mm). */
const CORNER = 5;
/** A line this far (radians) from square to the direction measured is not the wall that stops it. */
const SQUARE = (10 * Math.PI) / 180;
/** How many of the ways the lines run are tried. */
const MAX_AXES = 3;
/** Nearer than this (mm) is the head's own symbol or a light it sits by. */
const NEAREST = 80;

type Line = { a: Point; b: Point; style: number };

/** The lines near a point, in mm, long enough to be walls. `any`: each of them is one, not only two side by side. */
export type WallLines = { lines: readonly Line[]; any: boolean };

/** `lines` without the two long sides of closed boxes (BOX); `work`: every line of the page, for the short sides. */
function withoutBoxes(lines: readonly Line[], { coords, count }: Linework, s: Scale): readonly Line[] {
  const long = lines.filter(({ a, b }) => Math.hypot(b.x - a.x, b.y - a.y) <= BOX * THICKNESS.max);
  if (long.length < 2) return lines;
  const cell = (v: number) => Math.round(v / CORNER);
  const near = (p: Point, q: Point) => Math.abs(p.x - q.x) <= CORNER && Math.abs(p.y - q.y) <= CORNER;
  // The short lines that start at an end of a long one, by that end's cell.
  const from = new Map<string, Point[]>();
  for (const { a, b } of long) for (const p of [a, b]) for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) from.set(`${cell(p.x) + i},${cell(p.y) + j}`, []);
  for (let i = 0; i < count; i++) {
    const p = { x: coords[4 * i] * s.x, y: coords[4 * i + 1] * s.y };
    const q = { x: coords[4 * i + 2] * s.x, y: coords[4 * i + 3] * s.y };
    const L = Math.hypot(q.x - p.x, q.y - p.y);
    if (L < THICKNESS.min || L > THICKNESS.max) continue;
    from.get(`${cell(p.x)},${cell(p.y)}`)?.push(p, q);
    from.get(`${cell(q.x)},${cell(q.y)}`)?.push(q, p);
  }
  /** Where the short lines from `p` go, seen from it. */
  const sides = (p: Point): Point[] => {
    const out: Point[] = [];
    for (const i of [-1, 0, 1])
      for (const j of [-1, 0, 1]) {
        const ends = from.get(`${cell(p.x) + i},${cell(p.y) + j}`) ?? [];
        for (let k = 0; k < ends.length; k += 2) if (near(ends[k], p)) out.push({ x: ends[k + 1].x - ends[k].x, y: ends[k + 1].y - ends[k].y });
      }
    return out;
  };
  const boxed = new Set<Line>();
  for (const line of long) {
    const { a, b } = line;
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    const ends = sides(b);
    const closed = sides(a).some((u) => {
      const t = Math.hypot(u.x, u.y);
      if (L > BOX * t || Math.abs(u.x * (b.x - a.x) + u.y * (b.y - a.y)) > Math.sin(SQUARE) * t * L) return false;
      if (!ends.some((v) => near(u, v))) return false;
      const c = { x: a.x + u.x, y: a.y + u.y };
      const d = { x: b.x + u.x, y: b.y + u.y };
      return long.some((o) => o !== line && ((near(o.a, c) && near(o.b, d)) || (near(o.a, d) && near(o.b, c))));
    });
    if (closed) boxed.add(line);
  }
  return boxed.size > 0 ? lines.filter((l) => !boxed.has(l)) : lines;
}

/**
 * The lines within `reach` (mm) of any of `around` (page points) that may be walls. `walls`: 1 for each
 * line style that is a wall (null: not picked, any style).
 */
export function wallLines(work: Linework, around: readonly Point[], reach: number, s: Scale, walls: ArrayLike<number> | null = null): WallLines {
  const picked = walls !== null && work.styles !== undefined;
  const min = picked ? MIN_PICKED_LINE : MIN_WALL_LINE;
  const lines: Line[] = [];
  if (around.length === 0) return { lines, any: picked };
  const x0 = Math.min(...around.map((p) => p.x * s.x)) - reach;
  const x1 = Math.max(...around.map((p) => p.x * s.x)) + reach;
  const y0 = Math.min(...around.map((p) => p.y * s.y)) - reach;
  const y1 = Math.max(...around.map((p) => p.y * s.y)) + reach;
  const { coords, count, styles } = work;
  for (let i = 0; i < count; i++) {
    if (picked && walls![styles![i]] !== 1) continue;
    const ax = coords[4 * i] * s.x;
    const ay = coords[4 * i + 1] * s.y;
    const bx = coords[4 * i + 2] * s.x;
    const by = coords[4 * i + 3] * s.y;
    if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 || Math.max(ay, by) < y0 || Math.min(ay, by) > y1) continue;
    if (Math.hypot(bx - ax, by - ay) < min) continue;
    lines.push({ a: { x: ax, y: ay }, b: { x: bx, y: by }, style: styles?.[i] ?? 0 });
  }
  return { lines: picked ? lines : withoutBoxes(lines, work, s), any: picked };
}

/** The directions (radians, 0 to 90°) most of the lines near `p` (mm) run in or square to, the longest in all first. */
function axes(lines: readonly Line[], p: Point, reach: number): number[] {
  // A quarter turn is the same pair of directions, so angles are taken four times over; one bin a degree.
  const bins = new Map<number, { w: number; x: number; y: number }>();
  for (const { a, b } of lines) {
    if (Math.max(a.x, b.x) < p.x - reach || Math.min(a.x, b.x) > p.x + reach || Math.max(a.y, b.y) < p.y - reach || Math.min(a.y, b.y) > p.y + reach) continue;
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    const t = Math.atan2(b.y - a.y, b.x - a.x) * 4;
    const bin = (Math.round((t / (2 * Math.PI)) * 90) + 180) % 90;
    const at = bins.get(bin) ?? { w: 0, x: 0, y: 0 };
    at.w += L;
    at.x += L * Math.cos(t);
    at.y += L * Math.sin(t);
    bins.set(bin, at);
  }
  return [...bins.values()]
    .sort((a, b) => b.w - a.w)
    .slice(0, MAX_AXES)
    .map((v) => {
      const angle = Math.atan2(v.y, v.x) / 4;
      return angle < -1e-6 ? angle + Math.PI / 2 : Math.max(0, angle);
    });
}

type Hit = { d: number; style: number };

/** Where the lines square to `dir` (a unit vector) cross the ray from `p`: the distances, nearest first. */
function crossings(lines: readonly Line[], p: Point, dir: Point, reach: number): Hit[] {
  const out: Hit[] = [];
  for (const { a, b, style } of lines) {
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (Math.abs((b.x - a.x) * dir.x + (b.y - a.y) * dir.y) > Math.sin(SQUARE) * L) continue;
    const va = -(a.x - p.x) * dir.y + (a.y - p.y) * dir.x;
    const vb = -(b.x - p.x) * dir.y + (b.y - p.y) * dir.x;
    if (va * vb > 0 || va === vb) continue;
    const ua = (a.x - p.x) * dir.x + (a.y - p.y) * dir.y;
    const ub = (b.x - p.x) * dir.x + (b.y - p.y) * dir.y;
    const d = ua + ((ub - ua) * va) / (va - vb);
    if (d >= NEAREST && d <= reach) out.push({ d, style });
  }
  return out.sort((x, y) => x.d - y.d);
}

/** Hits evenly spaced beyond or before a pair (within this ratio) are hatching or a grid, not two faces. */
const EVEN = { min: 0.7, max: 1.45 } as const;

/** How far the wall is from `p` (mm) in `dir` (a unit vector), within `reach`; null: none found. */
export function wallAhead({ lines, any }: WallLines, p: Point, dir: Point, reach: number): number | null {
  const hits = crossings(lines, p, dir, reach + 2 * THICKNESS.max);
  if (any) return hits[0] && hits[0].d <= reach ? hits[0].d : null;
  const byStyle = new Map<number, number[]>();
  for (const { d, style } of hits) {
    const list = byStyle.get(style);
    if (!list) byStyle.set(style, [d]);
    else if (d - list[list.length - 1] > 1) list.push(d);
  }
  let nearest: number | null = null;
  for (const ds of byStyle.values()) {
    for (let i = 0; i < ds.length && ds[i] <= reach && (nearest === null || ds[i] < nearest); i++) {
      const j = ds.findIndex((d, k) => k > i && d - ds[i] >= THICKNESS.min);
      if (j < 0) break;
      const thick = ds[j] - ds[i];
      if (thick > THICKNESS.max) continue;
      const even = (gap: number) => gap / thick >= EVEN.min && gap / thick <= EVEN.max;
      if ((j + 1 < ds.length && even(ds[j + 1] - ds[j])) || (i > 0 && even(ds[i] - ds[i - 1]))) continue;
      nearest = ds[i];
      break;
    }
  }
  return nearest;
}

/** The walls round a head: `axis` (radians) is the first direction, the others follow a quarter turn apart; null: none found that way. */
export type WallsRound = { axis: number; d: [number | null, number | null, number | null, number | null] };

export const directionOf = (axis: number, quarter: number): Point => ({ x: Math.cos(axis + (quarter * Math.PI) / 2), y: Math.sin(axis + (quarter * Math.PI) / 2) });

/**
 * The walls in the four directions round `p` (mm). The directions are square to the walls there: of the
 * ways the lines near it run (and `prefer`, a pipe's), the one that finds the most and nearest walls.
 */
export function wallsRound(found: WallLines, p: Point, reach: number, prefer: number | null = null): WallsRound {
  let best: WallsRound = { axis: prefer ?? 0, d: [null, null, null, null] };
  let score = 0;
  const usual = prefer === null ? [0] : [prefer, 0];
  [...usual, ...axes(found.lines, p, reach)].forEach((axis, i) => {
    const d = [0, 1, 2, 3].map((q) => wallAhead(found, p, directionOf(axis, q), reach)) as WallsRound["d"];
    // Nearer walls count for more; a usual direction wins unless another is clearly better.
    const s = d.reduce<number>((n, v) => (v === null ? n : n + 1 / (1 + v / 1000)), 0) * (i < usual.length ? 1.15 : 1);
    if (s <= score + 1e-9) return;
    score = s;
    best = { axis, d };
  });
  return best;
}

/** Where any line of the drawing crosses the line through `p` (mm) along `dir`, within `reach` either way: signed distances (mm). An end being dragged stops at these. */
export function lineStops(work: Linework, p: Point, dir: Point, reach: number, s: Scale): number[] {
  const { coords, count, styles } = work;
  const lines: Line[] = [];
  for (let i = 0; i < count; i++) {
    const a = { x: coords[4 * i] * s.x, y: coords[4 * i + 1] * s.y };
    const b = { x: coords[4 * i + 2] * s.x, y: coords[4 * i + 3] * s.y };
    if (Math.max(a.x, b.x) < p.x - reach || Math.min(a.x, b.x) > p.x + reach || Math.max(a.y, b.y) < p.y - reach || Math.min(a.y, b.y) > p.y + reach) continue;
    if (Math.hypot(b.x - a.x, b.y - a.y) >= MIN_PICKED_LINE) lines.push({ a, b, style: styles?.[i] ?? 0 });
  }
  return [...crossings(lines, p, dir, reach).map((h) => h.d), ...crossings(lines, p, { x: -dir.x, y: -dir.y }, reach).map((h) => -h.d)];
}
