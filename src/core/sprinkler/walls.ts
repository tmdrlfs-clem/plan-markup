/**
 * Finding the walls round a head in the drawing's own lines (founder 2026-12-23), so its distance to
 * them can be shown without outlining a room. A drawing's lines are not named: a ceiling grid, hatching
 * and furniture are lines too. When the designer has shown which lines are walls (Dynamic fill's
 * Alt+click) only those count. Otherwise a wall is taken to be
 * two long lines side by side, a wall's thickness apart: its two faces, drawn or the edges of a filled
 * shape. The frame round a tag's text and a long light are closed boxes, not walls. Neither is a shape
 * standing on its own in a line style that draws no walls (founder review 2026-12-24: distances stopped at
 * slot diffusers and window grilles): walls run on from one to the next, symbols do not (lineKinds).
 * It is a proposal; the designer drags an end that is wrong. Lengths mm. Framework-free.
 */
import type { Point } from "@/core/markup/geometry";

/** The drawing's lines on a page: x1, y1, x2, y2 per segment in page points; `styles`: each one's line style; `styleKeys`: what each style looks like ("fill …": the edges of filled shapes). */
export type Linework = { coords: ArrayLike<number>; count: number; styles?: ArrayLike<number>; styleKeys?: readonly string[] };
/** mm per page point along x and y. */
type Scale = { x: number; y: number };

/** A line shorter than this (mm) is no wall. */
const MIN_WALL_LINE = 700;
/** Picked walls: any piece this long (mm) counts (a wall is cut up by doors and columns). */
const MIN_PICKED_LINE = 100;
/** The faces of a wall are this far apart (mm). */
const THICKNESS = { min: 50, max: 450 } as const;
/** Two lines not known to belong to a wall are its faces only when nearer (mm): dimension strings and table edges run farther apart. */
const MAX_UNKNOWN = 300;
/** A closed box no longer than this many times its width is a tag's frame, a light or a grille, not a piece of wall. */
const BOX = 6;
/** The corners of a box meet within this (mm). */
const CORNER = 5;
/** A line this far (radians) from square to the direction measured is not the wall that stops it. */
const SQUARE = (10 * Math.PI) / 180;
/** A distance to a wall is measured this near square to it (radians): a wall farther off square does not turn the distances its way. */
const TRUE = (2 * Math.PI) / 180;
/** Ends of lines within this (mm) meet. */
const JOIN = 10;
/** Shorter lines (mm) do not join walls up. */
const MIN_JOINING = 40;
/** Lines that run on this far (mm), and turn, are walls: a symbol is smaller, or one straight bar. */
const NETWORK = 3000;
/** A line style with at least this share of its shapes' long lines in such walls, one of them BUILDING (mm) long, draws walls: its small pieces are walls too. */
const WALL_STYLE = 0.6;
const BUILDING = 8000;
/** One with less than this share draws symbols alone: its loose lines are parts of them. */
const SYMBOL_STYLE = 0.2;
/** How many of the ways the lines run are tried. */
const MAX_AXES = 3;
/** Nearer than this (mm) is the head's own symbol or a light it sits by. */
const NEAREST = 80;

/** `max`: how far apart (mm) it and the wall's other face can be. */
type Line = { a: Point; b: Point; style: number; max: number };

/** The lines near a point, in mm, long enough to be walls. `any`: each of them is one, not only two side by side. `pieces`: shorter ones, the edges of solid wall: nothing is measured to them, nor through them. */
export type WallLines = { lines: readonly Line[]; any: boolean; pieces?: readonly Line[] };

/** What a line of the page is, as far as its own style tells: not known, a part of a symbol, a part of a wall. */
export const LINE = { unknown: 0, symbol: 1, wall: 2 } as const;
const kinds = new WeakMap<object, { x: number; y: number; of: Uint8Array | null }>();

/**
 * The LINE of each line of the page. Where a style mostly draws lines that join up and run on through the
 * building, what joins up in it is walls; in any other, what joins up into a small shape or one straight
 * bar is a symbol (a diffuser, a grille, a ceiling panel, furniture). A line on its own may be either.
 * null: the page has no walls that join up to tell the others by. Worked out once for a page's lines.
 */
export function lineKinds(work: Linework, s: Scale): Uint8Array | null {
  const key = work.coords as object;
  const known = kinds.get(key);
  if (known && known.x === s.x && known.y === s.y) return known.of;
  const of = findKinds(work, s);
  kinds.set(key, { x: s.x, y: s.y, of });
  return of;
}

function findKinds({ coords, count, styles }: Linework, s: Scale): Uint8Array | null {
  // The lines that count, in mm: ends in `P`, twice two figures each.
  const at: number[] = [];
  for (let i = 0; i < count; i++) if (Math.hypot((coords[4 * i + 2] - coords[4 * i]) * s.x, (coords[4 * i + 3] - coords[4 * i + 1]) * s.y) >= MIN_JOINING) at.push(i);
  const n = at.length;
  const P = new Float64Array(4 * n);
  at.forEach((i, k) => {
    for (let c = 0; c < 4; c++) P[4 * k + c] = coords[4 * i + c] * (c % 2 === 0 ? s.x : s.y);
  });
  const styleAt = (k: number) => styles?.[at[k]] ?? 0;
  const length = (k: number) => Math.hypot(P[4 * k + 2] - P[4 * k], P[4 * k + 3] - P[4 * k + 1]);
  const parent = Int32Array.from({ length: n }, (_, k) => k);
  const root = (k: number): number => {
    while (parent[k] !== k) k = parent[k] = parent[parent[k]];
    return k;
  };
  const join = (a: number, b: number) => {
    parent[root(a)] = root(b);
  };
  /** One number for a style and a cell of the page (cells from -COLS / 2 up). */
  const COLS = 1 << 18;
  const cellOf = (style: number, cx: number, cy: number) => (style * COLS + (cx + COLS / 2)) * COLS + (cy + COLS / 2);

  // Ends that meet: each end against those before it in the cells round it.
  const ends = new Map<number, number[]>();
  for (let e = 0; e < 2 * n; e++) {
    const x = P[2 * e];
    const y = P[2 * e + 1];
    const k = e >> 1;
    const cx = Math.floor(x / JOIN);
    const cy = Math.floor(y / JOIN);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) for (const o of ends.get(cellOf(styleAt(k), cx + i, cy + j)) ?? []) if (Math.abs(P[2 * o] - x) <= JOIN && Math.abs(P[2 * o + 1] - y) <= JOIN) join(o >> 1, k);
    const own = cellOf(styleAt(k), cx, cy);
    const list = ends.get(own);
    if (list) list.push(e);
    else ends.set(own, [e]);
  }

  // Ends on the way of a long line: a wall that meets another between its corners.
  const CELL = 1000;
  const long: number[] = [];
  const along = new Map<number, number[]>();
  for (let k = 0; k < n; k++) {
    const L = length(k);
    if (L < MIN_WALL_LINE) continue;
    long.push(k);
    const steps = Math.ceil(L / (CELL / 2));
    for (let i = 0; i <= steps; i++) {
      const cx = Math.floor((P[4 * k] + ((P[4 * k + 2] - P[4 * k]) * i) / steps) / CELL);
      const cy = Math.floor((P[4 * k + 1] + ((P[4 * k + 3] - P[4 * k + 1]) * i) / steps) / CELL);
      for (let u = -1; u <= 1; u++)
        for (let v = -1; v <= 1; v++) {
          const cell = cellOf(styleAt(k), cx + u, cy + v);
          const list = along.get(cell);
          if (!list) along.set(cell, [k]);
          else if (list[list.length - 1] !== k) list.push(k);
        }
    }
  }
  for (let e = 0; e < 2 * n; e++) {
    const x = P[2 * e];
    const y = P[2 * e + 1];
    const k = e >> 1;
    for (const o of along.get(cellOf(styleAt(k), Math.floor(x / CELL), Math.floor(y / CELL))) ?? []) {
      if (o === k) continue;
      const L = length(o);
      const dx = (P[4 * o + 2] - P[4 * o]) / L;
      const dy = (P[4 * o + 3] - P[4 * o + 1]) / L;
      const t = (x - P[4 * o]) * dx + (y - P[4 * o + 1]) * dy;
      if (t > -JOIN && t < L + JOIN && Math.abs((y - P[4 * o + 1]) * dx - (x - P[4 * o]) * dy) <= JOIN) join(o, k);
    }
  }

  // Each shape's size along and across its longest line.
  type Shape = { longest: number; lines: number; u0: number; u1: number; v0: number; v1: number; long: number; style: number };
  const shapes = new Map<number, Shape>();
  for (let k = 0; k < n; k++) {
    const r = root(k);
    const shape = shapes.get(r);
    if (!shape) shapes.set(r, { longest: k, lines: 1, u0: Infinity, u1: -Infinity, v0: Infinity, v1: -Infinity, long: 0, style: styleAt(k) });
    else {
      shape.lines++;
      if (length(k) > length(shape.longest)) shape.longest = k;
    }
  }
  for (let e = 0; e < 2 * n; e++) {
    const shape = shapes.get(root(e >> 1))!;
    const o = shape.longest;
    const L = length(o);
    const dx = (P[4 * o + 2] - P[4 * o]) / L;
    const dy = (P[4 * o + 3] - P[4 * o + 1]) / L;
    const u = P[2 * e] * dx + P[2 * e + 1] * dy;
    const v = P[2 * e + 1] * dx - P[2 * e] * dy;
    if (u < shape.u0) shape.u0 = u;
    if (u > shape.u1) shape.u1 = u;
    if (v < shape.v0) shape.v0 = v;
    if (v > shape.v1) shape.v1 = v;
  }
  for (const k of long) shapes.get(root(k))!.long += length(k);
  const small = (x: Shape) => Math.max(x.u1 - x.u0, x.v1 - x.v0) < NETWORK || Math.min(x.u1 - x.u0, x.v1 - x.v0) <= THICKNESS.max;
  // A line on its own is neither: a grid, a dimension, one face of a wall.
  const ofStyle = new Map<number, { walls: number; all: number; longest: number }>();
  for (const x of shapes.values()) {
    if (x.lines < 3 || x.long === 0) continue;
    const sum = ofStyle.get(x.style) ?? { walls: 0, all: 0, longest: 0 };
    if (!small(x)) {
      sum.walls += x.long;
      sum.longest = Math.max(sum.longest, x.u1 - x.u0, x.v1 - x.v0);
    }
    sum.all += x.long;
    ofStyle.set(x.style, sum);
  }
  const walls = (style: number) => {
    const sum = ofStyle.get(style);
    return sum !== undefined && sum.walls >= WALL_STYLE * sum.all && sum.longest >= BUILDING;
  };
  const symbols = (style: number) => {
    const sum = ofStyle.get(style);
    return sum !== undefined && sum.walls < SYMBOL_STYLE * sum.all;
  };
  if (![...ofStyle.keys()].some(walls)) return null;
  const of = new Uint8Array(count);
  for (let k = 0; k < n; k++) {
    const x = shapes.get(root(k))!;
    const shape = x.lines >= 3;
    if (shape && walls(x.style)) of[at[k]] = LINE.wall;
    else if (shape ? small(x) : symbols(x.style)) of[at[k]] = LINE.symbol;
  }
  return of;
}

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
  const pieces: Line[] = [];
  if (around.length === 0) return { lines, any: picked };
  // The far face of a wall at the end of the reach too.
  const far = reach + 2 * THICKNESS.max;
  const x0 = Math.min(...around.map((p) => p.x * s.x)) - far;
  const x1 = Math.max(...around.map((p) => p.x * s.x)) + far;
  const y0 = Math.min(...around.map((p) => p.y * s.y)) - far;
  const y1 = Math.max(...around.map((p) => p.y * s.y)) + far;
  const { coords, count, styles } = work;
  const kind = picked ? null : lineKinds(work, s);
  const solid = work.styleKeys?.map((key) => key.startsWith("fill"));
  for (let i = 0; i < count; i++) {
    if (picked ? walls![styles![i]] !== 1 : kind?.[i] === LINE.symbol) continue;
    const ax = coords[4 * i] * s.x;
    const ay = coords[4 * i + 1] * s.y;
    const bx = coords[4 * i + 2] * s.x;
    const by = coords[4 * i + 3] * s.y;
    if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 || Math.max(ay, by) < y0 || Math.min(ay, by) > y1) continue;
    const L = Math.hypot(bx - ax, by - ay);
    if (L < min && (kind?.[i] !== LINE.wall || !solid?.[styles![i]] || L < MIN_PICKED_LINE)) continue;
    (L < min ? pieces : lines).push({ a: { x: ax, y: ay }, b: { x: bx, y: by }, style: styles?.[i] ?? 0, max: kind && kind[i] === LINE.unknown ? MAX_UNKNOWN : THICKNESS.max });
  }
  return { lines: picked ? lines : withoutBoxes(lines, work, s), any: picked, pieces };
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

/** `turn`: how far (radians) the way must turn to be square to the line met. */
type Hit = { d: number; style: number; max: number; turn: number };

/** Where the lines square to `dir` (a unit vector) cross the ray from `p`: the distances, nearest first. */
function crossings(lines: readonly Line[], p: Point, dir: Point, reach: number): Hit[] {
  const out: Hit[] = [];
  for (const { a, b, style, max } of lines) {
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    const on = (b.x - a.x) * dir.x + (b.y - a.y) * dir.y;
    if (Math.abs(on) > Math.sin(SQUARE) * L) continue;
    const va = -(a.x - p.x) * dir.y + (a.y - p.y) * dir.x;
    const vb = -(b.x - p.x) * dir.y + (b.y - p.y) * dir.x;
    if (va * vb > 0 || va === vb) continue;
    const ua = (a.x - p.x) * dir.x + (a.y - p.y) * dir.y;
    const ub = (b.x - p.x) * dir.x + (b.y - p.y) * dir.y;
    const d = ua + ((ub - ua) * va) / (va - vb);
    // The line runs up to the left of the way when (b - a) turned from it is positive; along the way it leans by `on`.
    if (d >= NEAREST && d <= reach) out.push({ d, style, max, turn: -Math.asin(on / L) * Math.sign(vb - va) });
  }
  return out.sort((x, y) => x.d - y.d);
}

/** Lines spaced as a pair is, on either side of it, are hatching or a grid, not two faces: one just so, or two within this ratio (a wall lined on one side has three lines). */
const EVEN = { min: 0.7, max: 1.45, same: 0.05 } as const;

/** The first line of the nearest wall from `p` (mm) in `dir` (a unit vector), within `reach`; null: none found. */
function wallStop({ lines, any }: WallLines, p: Point, dir: Point, reach: number): Hit | null {
  const hits = crossings(lines, p, dir, reach + 2 * THICKNESS.max);
  if (any) return hits[0] && hits[0].d <= reach ? hits[0] : null;
  const byStyle = new Map<number, Hit[]>();
  for (const hit of hits) {
    const list = byStyle.get(hit.style);
    if (!list) byStyle.set(hit.style, [hit]);
    else if (hit.d - list[list.length - 1].d > 1) list.push(hit);
  }
  const pairs: { near: Hit; far: number }[] = [];
  for (const hs of byStyle.values()) {
    for (let i = 0; i < hs.length; i++) {
      const j = hs.findIndex((h, k) => k > i && h.d - hs[i].d >= THICKNESS.min);
      if (j < 0) break;
      const thick = hs[j].d - hs[i].d;
      if (thick > Math.min(hs[i].max, hs[j].max)) continue;
      const beside: number[] = [];
      for (let k = j; k + 1 < hs.length && k < j + 2; k++) beside.push(hs[k + 1].d - hs[k].d);
      if (i > 0) beside.push(hs[i].d - hs[i - 1].d);
      if (i > 1) beside.push(hs[i - 1].d - hs[i - 2].d);
      const next = [hs[j + 1] ? hs[j + 1].d - hs[j].d : 0, i > 0 ? hs[i].d - hs[i - 1].d : 0];
      if (next.some((gap) => Math.abs(gap / thick - 1) <= EVEN.same) || beside.filter((gap) => gap / thick >= EVEN.min && gap / thick <= EVEN.max).length >= 2) continue;
      pairs.push({ near: hs[i], far: hs[j].d });
    }
  }
  pairs.sort((x, y) => x.near.d - y.near.d);
  // Two walls do not interlock: a pair another starts inside of and ends beyond is a line drawn along that wall (a dimension's) with its own.
  const wall = pairs.find((x) => !pairs.some((y) => y.near.d >= x.near.d + THICKNESS.min && y.near.d < x.far && y.far >= x.far + THICKNESS.min));
  return wall && wall.near.d <= reach ? wall.near : null;
}

/** How far the wall is from `p` (mm) in `dir` (a unit vector), within `reach`; null: none found. */
export function wallAhead(found: WallLines, p: Point, dir: Point, reach: number): number | null {
  return wallStop(found, p, dir, reach)?.d ?? null;
}

/** Half a doorway (mm): a wall this near either side of a way stands across it. */
const DOORWAY = 500;
/** What stands this near the wall measured to (mm) belongs to it: a column, a lining. */
const AT_WALL = 600;

/** Whether the way from `p` goes through a doorway within `d` (mm): a wall across it close on both sides. */
const throughDoor = (found: WallLines, p: Point, dir: Point, d: number): boolean =>
  [DOORWAY, -DOORWAY].every((by) => wallStop(found, { x: p.x - dir.y * by, y: p.y + dir.x * by }, dir, d) !== null);

/** Whether a wall stands between `a` and `b` (mm), about square to the way from one to the other; so one with a doorway there. */
export function wallBetween(found: WallLines, a: Point, b: Point): boolean {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  if (d <= NEAREST) return false;
  const dir = { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
  return wallStop(found, a, dir, d) !== null || throughDoor(found, a, dir, d);
}

/** Whether a tape reaches the wall `d` ahead of `p` (mm): not through a doorway, nor through the short pieces of wall of a shaft or a riser. */
export function openTo(found: WallLines, p: Point, dir: Point, d: number): boolean {
  const all = { lines: [...found.lines, ...(found.pieces ?? [])], any: false };
  return wallStop(all, p, dir, d - AT_WALL) === null && !throughDoor(found, p, dir, d - AT_WALL);
}

/** The walls round a head: `axis` (radians) is the first direction, the others follow a quarter turn apart; null: none found that way. */
export type WallsRound = { axis: number; d: [number | null, number | null, number | null, number | null] };

export const directionOf = (axis: number, quarter: number): Point => ({ x: Math.cos(axis + (quarter * Math.PI) / 2), y: Math.sin(axis + (quarter * Math.PI) / 2) });

/**
 * The walls in the four directions round `p` (mm). The directions are square to the walls there: of the
 * ways the lines near it run (and `prefer`, a pipe's), the one that finds the most and nearest walls. A
 * wall the way does not meet square does not speak for it (founder review 2026-12-24: distances ran at a
 * slant), and one it nearly does turns it the last of the way: a pipe is seldom drawn quite true.
 */
export function wallsRound(found: WallLines, p: Point, reach: number, prefer: number | null = null): WallsRound {
  let best: WallsRound = { axis: prefer ?? 0, d: [null, null, null, null] };
  let score = 0;
  const round = (axis: number) => [0, 1, 2, 3].map((q) => wallStop(found, p, directionOf(axis, q), reach));
  const usual = prefer === null ? [0] : [prefer, 0];
  [...usual, ...axes(found.lines, p, reach)].forEach((way, i) => {
    let axis = way;
    let stops = round(axis);
    const nearest = stops.reduce<Hit | null>((n, h) => (h && Math.abs(h.turn) <= TRUE && (!n || h.d < n.d) ? h : n), null);
    if (nearest && Math.abs(nearest.turn) > 1e-6) {
      axis += nearest.turn;
      stops = round(axis);
    }
    // Nearer walls count for more; a usual direction wins unless another is clearly better.
    const s = stops.reduce<number>((n, h) => (h === null ? n : n + (Math.abs(h.turn) <= TRUE ? 1 : 0.01) / (1 + h.d / 1000)), 0) * (i < usual.length ? 1.15 : 1);
    if (s <= score + 1e-9) return;
    score = s;
    best = { axis, d: stops.map((h) => h?.d ?? null) as WallsRound["d"] };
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
    if (Math.hypot(b.x - a.x, b.y - a.y) >= MIN_PICKED_LINE) lines.push({ a, b, style: styles?.[i] ?? 0, max: THICKNESS.max });
  }
  return [...crossings(lines, p, dir, reach).map((h) => h.d), ...crossings(lines, p, { x: -dir.x, y: -dir.y }, reach).map((h) => -h.d)];
}
