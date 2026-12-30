/**
 * Head dimensions (founder request 2026-11-12): the distances an installer sets heads out by,
 * shown on the drawing and switched on or off from the 4541 panel. For each zone: the gaps between
 * the heads of a row, each row's end heads to the wall, the distance from one row to the next, and
 * the outer rows to the wall. Rows that repeat the row before them are not dimensioned again.
 *
 * The dimensions are ordinary dimension markups made on the fly (never stored), so the canvas, the
 * exported PDF and the print all draw them the way they draw a dimension. Pure.
 *
 * Founder 2026-12-23: each can be switched off by itself, so each has a key made of the heads and
 * pipes it is measured between; it is off when the first of them (its owner) lists the key.
 */
import type { Calibration } from "@/core/calibration/calibration";
import type { Point } from "@/core/markup/geometry";
import type { DimensionMarkup, Markup, MarkupStyle, ZoneMarkup } from "@/core/schema/markup";

import { connectionsOf } from "./connections";
import { headCentre, pageScaleOf, toMm, toPage, type HeadMarkup, type PageScale } from "./heads";
import { headsOnPipe, nearestOn, pipeLine, type PipeMarkup } from "./pipes";
import { rowSpacingLimit, type HazardRule } from "./rules/rules";

/** Thin and small, in a blue that is neither a head nor a markup default. */
export const HEAD_DIMENSION_STYLE: MarkupStyle = { color: "#1d4ed8", width: 0.35, fontSize: 5 };

/** A distance outside the rules. */
export const BAD_DIMENSION_STYLE: MarkupStyle = { ...HEAD_DIMENSION_STYLE, color: "#c8243a", width: 0.8 };
/** The figures along pipes and between heads laid out by hand: as large as their distance has room for (page points). */
const OPEN_FONT_PT = { min: 5, max: 9, share: 0.09 };
/** The figure's size for a distance `length` long (page points). */
export const openFontSize = (length: number): number => Math.min(OPEN_FONT_PT.max, Math.max(OPEN_FONT_PT.min, length * OPEN_FONT_PT.share));
/** How far a pipe's dimensions stand off it (page points: clear of the head symbols at the usual scales). */
const PIPE_DIMENSION_OFFSET_PT = 9;

/** Heads within this of one line (mm, across the rows) are one row. */
const ROW_TOL = 150;
/** Shorter than this (mm) is not worth a dimension. */
const MIN_DIM = 50;
/** Two figures within this (mm) are the same figure (a repeated row). */
const SAME = 5;

type Seg = [Point, Point];

/** Which switch of the panel a dimension answers to: between heads, to a wall, or along and between pipes. */
export type DimensionKind = "heads" | "walls" | "pipes";
/** What a dimension is measured between: `key` names it, `touches` are the heads and pipes it is of (its owner first). */
export type DimensionId = { key: string; kind: DimensionKind; touches: readonly string[] };
/** A dimension on the page, whether it is switched off by itself, and where the designer moved its figure (kept with its line; absent: not moved). */
export type SiteDimension = DimensionId & { markup: DimensionMarkup; off: boolean; moved?: Point };

/** The dimension between two heads, whichever way round. */
const betweenHeads = (a: string, b: string): DimensionId => {
  const touches = a < b ? [a, b] : [b, a];
  return { key: `h|${touches.join("|")}`, kind: "heads", touches };
};

/** Whether `id` is switched off by itself: its owner says so. */
export const isOff = (id: DimensionId, owners: ReadonlyMap<string, Pick<Markup, "dimensionsOff">>): boolean => owners.get(id.touches[0])?.dimensionsOff?.includes(id.key) ?? false;

/** Where the designer moved the figure of `id` to, kept with its line: its owner says so. */
export const movedTo = (id: DimensionId, owners: ReadonlyMap<string, Pick<Markup, "dimensionsMoved">>): Point | undefined => owners.get(id.touches[0])?.dimensionsMoved?.[id.key];

const rot = (p: Point, a: number): Point => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) });

/** The distance from `p` along the unit vector `d` to the first wall (Infinity: none). */
function rayToWall(p: Point, d: Point, rings: readonly (readonly Point[])[]): number {
  let best = Infinity;
  for (const r of rings)
    for (let i = 0; i < r.length; i++) {
      const a = r[i];
      const b = r[(i + 1) % r.length];
      const ex = b.x - a.x;
      const ey = b.y - a.y;
      const den = d.x * ey - d.y * ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((a.x - p.x) * ey - (a.y - p.y) * ex) / den;
      const u = ((a.x - p.x) * d.y - (a.y - p.y) * d.x) / den;
      if (t > 1e-6 && u >= -1e-9 && u <= 1 + 1e-9 && t < best) best = t;
    }
  return best;
}

/** The direction the rows run (radians, within ±45° of the page's x axis or y axis folded onto it). */
function rowAngle(heads: readonly Point[], outer: readonly Point[]): number {
  let sx = 0;
  let sy = 0;
  const add = (dx: number, dy: number, w: number) => {
    const a = 4 * Math.atan2(dy, dx);
    sx += w * Math.cos(a);
    sy += w * Math.sin(a);
  };
  if (heads.length >= 2) {
    for (const h of heads) {
      let best: Point | null = null;
      let bd = Infinity;
      for (const g of heads) {
        const d = Math.hypot(g.x - h.x, g.y - h.y);
        if (g !== h && d > 1 && d < bd) {
          bd = d;
          best = g;
        }
      }
      if (best) add(best.x - h.x, best.y - h.y, 1);
    }
  }
  if (Math.hypot(sx, sy) < 1e-6) outer.forEach((p, i) => add(outer[(i + 1) % outer.length].x - p.x, outer[(i + 1) % outer.length].y - p.y, Math.hypot(outer[(i + 1) % outer.length].x - p.x, outer[(i + 1) % outer.length].y - p.y)));
  return Math.atan2(sy, sx) / 4;
}

/** The dimension segments of one zone, in mm (zone frame undone): [from, to] each. */
export function headDimensionSegments(outer: readonly Point[], holes: readonly (readonly Point[])[], heads: readonly Point[]): Seg[] {
  return zoneSegments(outer, holes, heads).map((z) => z.seg);
}

/** `from`: the head (its place in `heads`) the segment is measured at; `to`: the other head, or the way to the wall (0 along the row, 1 up, 2 back, 3 down). */
type ZoneSegment = { seg: Seg; from: number; to: { head: number } | { wall: number } };

/** A head this much of the maximum spacing to one side, at most, is on the way from one place to the other (the next row, staggered or not). */
const BETWEEN = 0.6;

/** Whether a room's figure breaks the rule: over the maximum with no head on the way, or two heads under the minimum apart. */
function zoneSegmentBad({ seg: [a, b], from, to }: ZoneSegment, heads: readonly Point[], rule: HazardRule): boolean {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  if ("head" in to && Math.hypot(heads[to.head].x - heads[from].x, heads[to.head].y - heads[from].y) < rule.Smin * 1000 - 1) return true;
  if (d <= ("head" in to ? rule.Smax : rule.Wmax) * 1000 + 1) return false;
  const dir = { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
  return !heads.some((c, i) => {
    if (i === from || ("head" in to && i === to.head)) return false;
    const u = (c.x - a.x) * dir.x + (c.y - a.y) * dir.y;
    return u > MIN_DIM && u < d - MIN_DIM && Math.abs((c.y - a.y) * dir.x - (c.x - a.x) * dir.y) <= BETWEEN * rule.Smax * 1000;
  });
}

function zoneSegments(outer: readonly Point[], holes: readonly (readonly Point[])[], heads: readonly Point[]): ZoneSegment[] {
  if (heads.length === 0 || outer.length < 3) return [];
  const theta = rowAngle(heads, outer);
  const loc = (p: Point) => rot(p, -theta);
  const rings = [outer, ...holes].map((r) => r.map(loc));
  type At = Point & { i: number };
  const pts: At[] = heads.map((h, i) => ({ ...loc(h), i })).sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: At[][] = [];
  for (const p of pts) {
    const last = rows[rows.length - 1];
    if (last && p.y - last[last.length - 1].y <= ROW_TOL) last.push(p);
    else rows.push([p]);
  }
  for (const r of rows) r.sort((a, b) => a.x - b.x);

  const out: ZoneSegment[] = [];
  const push = (a: Point, b: Point, from: number, to: ZoneSegment["to"]) => {
    if (Math.hypot(b.x - a.x, b.y - a.y) >= MIN_DIM) out.push({ seg: [rot(a, theta), rot(b, theta)], from, to });
  };
  const wall = (p: At, dx: number, dy: number) => {
    const t = rayToWall(p, { x: dx, y: dy }, rings);
    if (Number.isFinite(t)) push(p, { x: p.x + dx * t, y: p.y + dy * t }, p.i, { wall: dx > 0 ? 0 : dy > 0 ? 1 : dx < 0 ? 2 : 3 });
    return t;
  };

  let prevSig: number[] | null = null;
  rows.forEach((row, ri) => {
    // Along the row: wall, gaps, wall. A row with the figures of the row before it is not repeated.
    const first = row[0];
    const last = row[row.length - 1];
    const sig = [rayToWall(first, { x: -1, y: 0 }, rings), ...row.map((p) => p.x), rayToWall(last, { x: 1, y: 0 }, rings)];
    const repeat = prevSig !== null && prevSig.length === sig.length && sig.every((v, i) => Math.abs(v - prevSig![i]) <= SAME || (v === Infinity && prevSig![i] === Infinity));
    prevSig = sig;
    if (!repeat) {
      wall(first, -1, 0);
      for (let i = 0; i + 1 < row.length; i++) {
        const a = row[i];
        const b = row[i + 1];
        const gap = b.x - a.x;
        // A wall between two heads of a row: each is dimensioned to the wall, not to the other.
        if (rayToWall(a, { x: 1, y: 0 }, rings) < gap - 1) {
          wall(a, 1, 0);
          wall(b, -1, 0);
        } else push(a, { x: b.x, y: a.y }, a.i, { head: b.i });
      }
      wall(last, 1, 0);
    }
    // Across the rows, at the row's first head: up to the row before (or the wall when it is nearer
    // or there is none), and down to the wall from the last row (or when a wall is nearer than the next row).
    const up = rayToWall(first, { x: 0, y: -1 }, rings);
    const prev = ri > 0 ? rows[ri - 1][0] : null;
    if (prev === null || up < first.y - prev.y - 1) wall(first, 0, -1);
    else push({ x: first.x, y: prev.y }, first, prev.i, { head: first.i });
    const down = rayToWall(first, { x: 0, y: 1 }, rings);
    const nextY = ri + 1 < rows.length ? rows[ri + 1][0].y : null;
    if (nextY === null || down < nextY - first.y - 1) wall(first, 0, 1);
  });
  return out;
}

const dimId = (n: number) => `00000000-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

/**
 * The head dimensions of `zone` on its page (ids from `firstId` up; they are never stored). Empty on
 * an uncalibrated page. `style`: how they are drawn; `rule`: the figures of its hazard class, one that
 * breaks them is drawn as such (founder 2026-12-30: as a distance found by To walls is).
 */
export function zoneDimensions(
  zone: ZoneMarkup,
  heads: readonly HeadMarkup[],
  calibration: Pick<Calibration, "xFactor" | "yFactor"> | null,
  userUnit = 1,
  firstId = 0,
  style: MarkupStyle = HEAD_DIMENSION_STYLE,
  rule: HazardRule | null = null,
): (DimensionId & { markup: DimensionMarkup })[] {
  if (!calibration || heads.length === 0) return [];
  const s = pageScaleOf(calibration, userUnit);
  const mm = (r: readonly Point[]) => r.map((p) => toMm(p, s));
  const centres = heads.map((h) => toMm(headCentre(h), s));
  const segs = zoneSegments(mm(zone.points), (zone.holes ?? []).map(mm), centres);
  return segs.map((segment, i) => {
    const {
      seg: [a, b],
      from,
      to,
    } = segment;
    const bad = rule !== null && zoneSegmentBad(segment, centres, rule);
    const pa = toPage(a, s);
    const pb = toPage(b, s);
    const at = heads[from].id;
    return {
      ...("head" in to ? betweenHeads(at, heads[to.head].id) : { key: `w|${at}|${to.wall}`, kind: "walls" as const, touches: [at] }),
      markup: {
        id: dimId(firstId + i),
        pageId: zone.pageId,
        createdAt: "",
        style: bad ? { ...style, color: BAD_DIMENSION_STYLE.color, width: style.width * 2 } : style,
        type: "dimension" as const,
        site: true as const,
        // The dimension line runs through the measured points themselves (no offset).
        points: [pa, pb, { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 }],
      },
    };
  });
}

/** The same, as dimension markups alone. */
export function headDimensions(
  zone: ZoneMarkup,
  heads: readonly HeadMarkup[],
  calibration: Pick<Calibration, "xFactor" | "yFactor"> | null,
  userUnit = 1,
  firstId = 0,
): DimensionMarkup[] {
  return zoneDimensions(zone, heads, calibration, userUnit, firstId).map((d) => d.markup);
}

/** A distance between heads or pipes outside the rooms (mm), whether it breaks a rule, and the pipes it is measured on. */
export type OpenDimension = { a: Point; b: Point; bad: boolean; pipes: readonly string[]; offset: boolean; id: DimensionId };

/** Two pipes within this angle (radians) run alongside each other. */
const PARALLEL = (2 * Math.PI) / 180;
/** Heads or pipes farther apart than this many times the maximum spacing are not neighbours. */
const NEIGHBOUR_PIPES = 2;
const NEIGHBOUR_HEADS = 1.5;

/**
 * Founder 2026-12-22: the distances of heads laid out by hand. Along each pipe: its start to the first
 * head, head to head, and the last head to its end; from each pipe to the next one alongside; and
 * between heads on no pipe and in no zone that line up with each other. One over the maximum
 * or under the minimum spacing is `bad`; so is a pipe farther from the next than the area per head
 * allows at its head spacing. `ruleOf`: a head's figures (null: no hazard class, never bad).
 * Heads joined to a pipe by a flexi or a branch have their distances along the pipe (founder
 * 2026-12-23): at the heads when they are in one row, else along the pipe; a branch has its length.
 * `zones`: the ids of the page's zones; heads that share one are left to its own dimensions.
 * Walls are not known here, so a distance may cross one.
 */
export function openDimensions(
  pipes: readonly PipeMarkup[],
  heads: readonly HeadMarkup[],
  ruleOf: (h: HeadMarkup) => HazardRule | null,
  s: PageScale,
  zones: ReadonlySet<string> = new Set(),
): OpenDimension[] {
  const out: OpenDimension[] = [];
  const add = (a: Point, b: Point, bad: boolean, on: readonly string[], offset: boolean, id: DimensionId) => {
    if (Math.hypot(b.x - a.x, b.y - a.y) >= MIN_DIM) out.push({ a, b, bad, pipes: on, offset, id });
  };
  const ofPipe = (what: string, ...touches: string[]): DimensionId => ({ key: [what, ...touches].join("|"), kind: "pipes", touches });
  const outside = (d: number, max: number, min: number) => d > max + 1 || d < min - 1;
  const onPipe = new Set<string>();
  const zoneOf = (h: HeadMarkup | undefined) => (h?.head.zoneId && zones.has(h.head.zoneId) ? h.head.zoneId : null);
  const sameZone = (a: HeadMarkup | undefined, b: HeadMarkup | undefined) => zoneOf(a) !== null && zoneOf(a) === zoneOf(b);

  const runs = pipes.map((pipe) => {
    const line = pipeLine(pipe, s);
    const on = headsOnPipe(pipe, heads, s);
    on.forEach((h) => onPipe.add(h.head.id));
    const dir = { x: (line.b.x - line.a.x) / (line.length || 1), y: (line.b.y - line.a.y) / (line.length || 1) };
    const at = (t: number): Point => ({ x: line.a.x + dir.x * t, y: line.a.y + dir.y * t });
    const rule = on.length > 0 ? ruleOf(on[0].head) : null;
    let widest = 0;
    on.forEach(({ head, t }, i) => {
      if (i === 0) return;
      const gap = t - on[i - 1].t;
      widest = Math.max(widest, gap);
      const r = ruleOf(head);
      if (!sameZone(head, on[i - 1].head)) add(at(on[i - 1].t), at(t), r !== null && outside(gap, r.Smax * 1000, r.Smin * 1000), [pipe.id], true, betweenHeads(on[i - 1].head.id, head.id));
    });
    if (on.length > 0) {
      add(at(0), at(on[0].t), false, [pipe.id], true, ofPipe("s", pipe.id));
      add(at(on[on.length - 1].t), at(line.length), false, [pipe.id], true, ofPipe("e", pipe.id));
    }
    return { pipe, ...line, dir, on, rule, widest, at };
  });

  // Pipe to pipe: each to the nearest one alongside it on either side, every pair once.
  type Run = (typeof runs)[number];
  const pairs = new Set<string>();
  for (const p of runs) {
    if (!p.rule || p.length < MIN_DIM) continue;
    const best: { left?: { d: number; from: Point; to: Point; q: Run }; right?: { d: number; from: Point; to: Point; q: Run } } = {};
    for (const q of runs) {
      if (q === p || !q.rule || q.pipe.pageId !== p.pipe.pageId || q.length < MIN_DIM) continue;
      if (Math.abs(p.dir.x * q.dir.y - p.dir.y * q.dir.x) > Math.sin(PARALLEL)) continue;
      // The stretch of p that q runs beside, and a head of p in it (else its middle).
      const t0 = (q.a.x - p.a.x) * p.dir.x + (q.a.y - p.a.y) * p.dir.y;
      const t1 = (q.b.x - p.a.x) * p.dir.x + (q.b.y - p.a.y) * p.dir.y;
      const lo = Math.max(0, Math.min(t0, t1));
      const hi = Math.min(p.length, Math.max(t0, t1));
      if (hi - lo < MIN_DIM) continue;
      const head = p.on.find((h) => h.t >= lo - 1 && h.t <= hi + 1);
      if (head && q.on.some((h) => sameZone(h.head, head.head))) continue;
      const from = p.at(head?.t ?? (lo + hi) / 2);
      const n = nearestOn(q.a, q.b, from);
      if (n.d < MIN_DIM || n.d > NEIGHBOUR_PIPES * p.rule.Smax * 1000) continue;
      const side = p.dir.x * (n.at.y - from.y) - p.dir.y * (n.at.x - from.x) > 0 ? "left" : "right";
      if (!best[side] || n.d < best[side].d) best[side] = { d: n.d, from, to: n.at, q };
    }
    for (const b of [best.left, best.right]) {
      if (!b) continue;
      const two = [p.pipe.id, b.q.pipe.id].sort();
      const pair = two.join(" ");
      if (pairs.has(pair)) continue;
      pairs.add(pair);
      const spacing = Math.max(p.widest, b.q.widest) / 1000;
      const limit = spacing > 0 ? rowSpacingLimit(p.rule, Math.min(spacing, p.rule.Smax)) : p.rule.Smax;
      add(b.from, b.to, outside(b.d, limit * 1000, p.rule.Smin * 1000), [p.pipe.id, b.q.pipe.id], false, ofPipe("p", ...two));
    }
  }

  // Heads joined to a pipe: from one to the next along it (heads opposite each other are one place).
  const connections = connectionsOf(pipes, heads, s);
  const chained = new Map<string, Run>();
  for (const run of runs) {
    const mine = connections.filter((c) => c.pipe === run.pipe).sort((x, y) => x.t - y.t);
    if (mine.length === 0) continue;
    for (const c of mine) if (c.kind === "branch") add(c.line[0], c.line[1], false, [run.pipe.id], true, ofPipe("b", c.head.id, run.pipe.id));
    const sides = mine.map((c) => c.side);
    const inRow = Math.max(...sides) - Math.min(...sides) <= ROW_TOL;
    // The pipe's own heads have their figures along it: heads either side are left to the figures below.
    if (!inRow && run.on.length > 0) continue;
    let last = mine[0];
    chained.set(last.head.id, run);
    for (const c of mine.slice(1)) {
      chained.set(c.head.id, run);
      const gap = c.t - last.t;
      if (gap < ROW_TOL) continue;
      const from = toMm(headCentre(last.head), s);
      const to = toMm(headCentre(c.head), s);
      const r = ruleOf(c.head);
      const bad = r !== null && (gap > r.Smax * 1000 + 1 || Math.hypot(to.x - from.x, to.y - from.y) < r.Smin * 1000 - 1);
      if (!sameZone(c.head, last.head)) add(inRow ? from : run.at(last.t), inRow ? to : run.at(c.t), bad, [run.pipe.id], !inRow, betweenHeads(last.head.id, c.head.id));
      last = c;
    }
  }

  // Heads on their own: to the next one across and the next one up the page that is in line with it.
  // A figure the row before shows at the same place is not shown again.
  const alone = heads.filter((h) => !onPipe.has(h.id) && zoneOf(h) === null).map((h) => ({ h, c: toMm(headCentre(h), s) }));
  for (const [u, v] of [
    ["x", "y"],
    ["y", "x"],
  ] as const) {
    const seen: { page: string; from: number; d: number; row: number }[] = [];
    for (const { h, c } of [...alone].sort((a, b) => a.c[v] - b.c[v])) {
      const rule = ruleOf(h);
      if (!rule) continue;
      const reach = NEIGHBOUR_HEADS * rule.Smax * 1000;
      let next: { d: number; c: Point; id: string } | null = null;
      for (const o of alone) {
        const d = o.c[u] - c[u];
        if (o.h === h || o.h.pageId !== h.pageId || d <= MIN_DIM || d > reach || Math.abs(o.c[v] - c[v]) > ROW_TOL) continue;
        // Along the pipe both are joined to: shown already.
        const run = chained.get(h.id);
        if (run && run === chained.get(o.h.id) && Math.abs(run.dir[u]) > Math.SQRT1_2) continue;
        if (!next || d < next.d) next = { d, c: o.c, id: o.h.id };
      }
      if (!next) continue;
      const { d } = next;
      const bad = outside(d, rule.Smax * 1000, rule.Smin * 1000);
      const before = seen.find((k) => k.page === h.pageId && Math.abs(k.from - c[u]) <= ROW_TOL && Math.abs(k.d - d) <= SAME && c[v] - k.row <= reach);
      if (before) before.row = c[v];
      else seen.push({ page: h.pageId, from: c[u], d, row: c[v] });
      if (!before || bad) add(c, next.c, bad, [], false, betweenHeads(h.id, next.id));
    }
  }
  return out;
}

/** `dims` as dimension markups on `pageId` (ids from `firstId` up; never stored). `size`: their figures' size, their line width and how far those along a pipe stand off it; absent: by their length. */
export function openDimensionMarkups(dims: readonly OpenDimension[], pageId: string, s: PageScale, firstId: number, size?: { fontSize: number; width: number; offset: number }): DimensionMarkup[] {
  return dims.map((d, i) => {
    const a = toPage(d.a, s);
    const b = toPage(d.b, s);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    // Off the pipe to the upper side of the page (the left of a pipe that runs straight up it).
    let n = { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
    if (n.y < -1e-6 || (Math.abs(n.y) <= 1e-6 && n.x > 0)) n = { x: -n.x, y: -n.y };
    const o = d.offset ? (size?.offset ?? PIPE_DIMENSION_OFFSET_PT) : 0;
    return {
      id: dimId(firstId + i),
      pageId,
      createdAt: "",
      style: { ...(d.bad ? BAD_DIMENSION_STYLE : HEAD_DIMENSION_STYLE), ...(size ? { fontSize: size.fontSize, width: size.width * (d.bad ? 2 : 1) } : { fontSize: openFontSize(len) }) },
      type: "dimension" as const,
      site: true as const,
      points: [a, b, { x: mid.x + n.x * o, y: mid.y + n.y * o }],
    };
  });
}
