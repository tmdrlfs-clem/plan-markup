/**
 * Heads' distances to the walls (founder 2026-12-23): the app proposes them from the drawing's lines
 * (walls.ts) and the designer drags an end that is wrong onto the right line. Each is an ordinary
 * dimension markup flagged `wall`, starting at its head's centre: that is what ties the two together.
 * When the head moves the distance follows, the wall stays where it is; when the head goes, so does
 * the distance. Lengths mm on the calibrated page. Framework-free.
 */
import { opParts, type DocOp, type SimpleDocOp } from "@/core/commands/ops";
import { uuidv7 } from "@/core/ids/uuid";
import type { Point } from "@/core/markup/geometry";
import type { DimensionMarkup, Markup } from "@/core/schema/markup";

import { connectionsOf } from "./connections";
import { BAD_DIMENSION_STYLE, HEAD_DIMENSION_STYLE, openFontSize } from "./dimensions";
import { headCentre, isHead, toMm, toPage, type HeadMarkup, type PageScale } from "./heads";
import { headsOnPipe, pipeLine, type PipeMarkup, type ScaleOf } from "./pipes";
import type { HazardRule } from "./rules/rules";
import { directionOf, openTo, wallAhead, type WallLines, wallsRound } from "./walls";

export type WallDimension = DimensionMarkup & { wall: true };
export const WALL_DIMENSION_SUBJECT = "Wall distance";
/** A distance that starts this near a head's centre (mm) is that head's. */
const AT_HEAD = 2;
/** Shorter than this (mm) is no distance. */
const MIN = 50;
/** Heads farther than this many times the maximum spacing from a wall have none there. */
export const WALL_REACH = 1.5;
/** A head this much of the maximum spacing to one side, at most, is between a head and the wall (the next row, staggered or not). */
const BETWEEN = 0.6;
/** Rows within this (mm) of the same distance are shown it once. */
const SAME = 20;
/** Heads this near one line (mm) are set out as one row: one figure places them all. */
const IN_LINE = 25;
/** A figure's end this near a head's place along it (mm) is at that head. */
const AT_END = 5;
/** A head no other figure places is measured to a wall as far off as this many times the maximum spacing. */
export const FAR_REACH = 4;

export function isWallDimension(m: Markup): m is WallDimension {
  return m.type === "dimension" && m.wall === true;
}

const lineOf = (m: WallDimension, s: PageScale) => {
  const a = toMm(m.points[0], s);
  const b = toMm(m.points[1], s);
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  return { a, b, d, dir: d > 0 ? { x: (b.x - a.x) / d, y: (b.y - a.y) / d } : { x: 1, y: 0 } };
};

/** The three points of a wall distance from `a` to `b` (mm): its line runs through both. */
function pointsOf(a: Point, b: Point, s: PageScale): DimensionMarkup["points"] {
  const p = toPage(a, s);
  const q = toPage(b, s);
  return [p, q, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }];
}

export function wallDimension(a: Point, b: Point, pageId: string, s: PageScale, createdAt: string, id: string = uuidv7()): WallDimension {
  const points = pointsOf(a, b, s);
  const length = Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y);
  return { id, pageId, createdAt, type: "dimension", wall: true, subject: WALL_DIMENSION_SUBJECT, style: { ...HEAD_DIMENSION_STYLE, fontSize: openFontSize(length) }, points };
}

/** The head `m` starts at; null: none (it was moved off by hand). */
export function headOfWall(m: WallDimension, heads: readonly HeadMarkup[], s: PageScale): HeadMarkup | null {
  const a = toMm(m.points[0], s);
  return heads.find((h) => {
    if (h.pageId !== m.pageId) return false;
    const c = toMm(headCentre(h), s);
    return Math.hypot(c.x - a.x, c.y - a.y) <= AT_HEAD;
  }) ?? null;
}

/** The wall distances among `markups` that are a head's (they follow it, so nothing else moves them). */
export function attachedWalls(markups: readonly Markup[], scaleOf: ScaleOf): Set<string> {
  const out = new Set<string>();
  const heads = markups.filter(isHead);
  for (const m of markups) {
    if (!isWallDimension(m)) continue;
    const s = scaleOf(m.pageId);
    if (s && headOfWall(m, heads, s)) out.add(m.id);
  }
  return out;
}

export type WallAsk = {
  /** The heads to measure. */
  targets: readonly HeadMarkup[];
  /** The page's heads, pipes and wall distances already there. */
  heads: readonly HeadMarkup[];
  pipes: readonly PipeMarkup[];
  walls: readonly WallDimension[];
  lines: WallLines;
  ruleOf: (h: HeadMarkup) => HazardRule | null;
  scale: PageScale;
  /** The other distances the drawing shows between heads and pipes (mm). Given, every head is set out: one no figure ties to a wall gets its own. */
  links?: readonly { a: Point; b: Point }[];
  /** Whether a wall stands between two places (mm): heads either side of one are set out each from their own room. */
  between?: (a: Point, b: Point) => boolean;
};

/**
 * The distances to propose, from the head to the wall (mm). Across and along the walls round each head
 * (or its pipe): the nearer wall, and the farther one too when it is over the maximum. None where
 * another head comes before the wall or the head already has one that way. Heads of a row the same
 * distance from the same wall are shown it once.
 * Founder 2026-12-23 (heads are set out on site from the figures alone): with `links`, every head, or
 * the row it is in, that no figure then ties to a wall across or along gets its distance to the nearer
 * one, over other heads if need be. A row ends at a wall (`between`): a tape does not go through it.
 */
export function proposeWalls({ targets, heads, pipes, walls, lines, ruleOf, scale: s, links, between }: WallAsk): { head: HeadMarkup; a: Point; b: Point }[] {
  const along = new Map<string, number>();
  const angle = (p: PipeMarkup) => {
    const { a, b } = pipeLine(p, s);
    const t = Math.atan2(b.y - a.y, b.x - a.x) % (Math.PI / 2);
    return t < 0 ? t + Math.PI / 2 : t;
  };
  for (const c of connectionsOf(pipes, heads, s)) along.set(c.head.id, angle(c.pipe));
  for (const p of pipes) for (const { head } of headsOnPipe(p, heads, s)) along.set(head.id, angle(p));
  const centres = heads.map((h) => ({ h, c: toMm(headCentre(h), s) }));

  const out: { head: HeadMarkup; a: Point; b: Point }[] = [];
  const across = (dir: Point, p: Point) => ({ along: p.x * dir.x + p.y * dir.y, at: p.y * dir.x - p.x * dir.y });
  // A row's distance already there is not asked for again by its other heads (one head on its own always gets its own).
  const frames: Frame[] = [];
  const rows: { dir: Point; wall: number; d: number; at: number }[] = targets.length < 2 ? [] : walls.map((w) => {
    const { a, d, dir } = lineOf(w, s);
    const { along: from, at } = across(dir, a);
    return { dir, wall: from + d, d, at };
  });
  for (const head of targets) {
    const rule = ruleOf(head);
    if (!rule) continue;
    const max = rule.Smax * 1000;
    const p = toMm(headCentre(head), s);
    const { axis, d } = wallsRound(lines, p, WALL_REACH * max, along.get(head.id) ?? null);
    frames.push({ head, p, max, axis });
    const has = walls.filter((w) => headOfWall(w, [head], s)).map((w) => lineOf(w, s).dir);
    const ways = [0, 1, 2, 3].map((q) => {
      const dir = directionOf(axis, q);
      const wall = d[q] !== null && d[q] > max && !openTo(lines, p, dir, d[q]) ? null : d[q];
      const before = centres.some(({ h, c }) => {
        const u = (c.x - p.x) * dir.x + (c.y - p.y) * dir.y;
        const v = Math.abs((c.y - p.y) * dir.x - (c.x - p.x) * dir.y);
        return h !== head && u > MIN && v <= BETWEEN * max && (wall === null || u < wall);
      });
      return { dir, d: wall === null || before ? null : wall, there: has.some((k) => k.x * dir.x + k.y * dir.y > Math.SQRT1_2) };
    });
    for (const q of [0, 1]) {
      const pair = [ways[q], ways[q + 2]];
      const found = pair.filter((w) => w.d !== null).sort((x, y) => x.d! - y.d!);
      found.forEach((w, i) => {
        if (w.there || w.d! < MIN) return;
        // The farther wall only when it is too far; so with the other already shown.
        if ((i > 0 || pair.some((o) => o !== w && o.there)) && w.d! <= rule.Wmax * 1000 + 1) return;
        const { dir } = w;
        const { along: from, at } = across(dir, p);
        const wall = from + w.d!;
        const row = rows.find((r) => r.dir.x * dir.x + r.dir.y * dir.y > 0.9999 && Math.abs(r.wall - wall) <= SAME && Math.abs(r.d - w.d!) <= SAME && Math.abs(r.at - at) <= WALL_REACH * max);
        if (row) {
          row.at = at;
          return;
        }
        rows.push({ dir, wall, d: w.d!, at });
        out.push({ head, a: p, b: { x: p.x + dir.x * w.d!, y: p.y + dir.y * w.d! } });
      });
    }
  }
  if (!links) return out;
  const tied = [...links.filter((l) => !between?.(l.a, l.b)), ...walls.map((w) => lineOf(w, s)), ...out];
  const toWall = [...walls.map((w) => lineOf(w, s)), ...out];
  out.push(...unplaced(frames, centres, tied, toWall, lines, between));
  return out;
}

type Frame = { head: HeadMarkup; p: Point; max: number; axis: number };

/**
 * The distances to walls that place what the figures do not: along each way the heads are set out by,
 * the heads in line and those a figure joins are one set; a set with no figure to a wall gets one, from
 * the head of `frames` with the nearest wall that way (a wall over its maximum spacing away included).
 */
function unplaced(frames: readonly Frame[], centres: readonly { h: HeadMarkup; c: Point }[], links: readonly { a: Point; b: Point }[], toWall: readonly { a: Point; b: Point }[], lines: WallLines, between: WallAsk["between"] = () => false): { head: HeadMarkup; a: Point; b: Point }[] {
  const out: { head: HeadMarkup; a: Point; b: Point }[] = [];
  // The ways the heads are set out by, within a degree (a quarter turn is the same way).
  const quarter = Math.PI / 2;
  const turns = new Map<number, Frame[]>();
  for (const f of frames) {
    const a = ((f.axis % quarter) + quarter) % quarter;
    const same = [...turns.keys()].find((k) => Math.min(Math.abs(k - a), quarter - Math.abs(k - a)) < Math.PI / 180);
    if (same === undefined) turns.set(a, [f]);
    else turns.get(same)!.push(f);
  }
  for (const [axis, mine] of turns)
    for (const q of [0, 1]) {
      const dir = directionOf(axis, q);
      const place = (p: Point) => ({ u: p.x * dir.x + p.y * dir.y, v: p.y * dir.x - p.x * dir.y });
      const reach = 2 * Math.max(...mine.map((f) => f.max));
      const at = centres.map(({ h, c }) => ({ h, c, ...place(c) }));
      const parent = at.map((_, i) => i);
      const root = (i: number): number => {
        while (parent[i] !== i) i = parent[i] = parent[parent[i]];
        return i;
      };
      const join = (is: readonly number[]) => is.forEach((i) => (parent[root(i)] = root(is[0])));
      const byU = at.map((_, i) => i).sort((i, j) => at[i].u - at[j].u);
      byU.forEach((i, k) => {
        for (let m = k + 1; m < byU.length && at[byU[m]].u - at[i].u <= IN_LINE; m++) if (Math.abs(at[byU[m]].v - at[i].v) <= reach && root(i) !== root(byU[m]) && !between(at[i].c, at[byU[m]].c)) join([i, byU[m]]);
      });
      const headsAt = (p: Point) => {
        const { u, v } = place(p);
        return byU.filter((i) => Math.abs(at[i].u - u) <= AT_END && Math.abs(at[i].v - v) <= reach && !between(p, at[i].c));
      };
      const runs = (l: { a: Point; b: Point }) => {
        const [a, b] = [place(l.a), place(l.b)];
        return Math.abs(a.v - b.v) <= 0.02 * Math.abs(a.u - b.u);
      };
      for (const l of links) if (runs(l)) join([...headsAt(l.a), ...headsAt(l.b)]);
      const done = new Set<number>();
      for (const w of toWall) if (runs(w)) headsAt(w.a).forEach((i) => done.add(root(i)));
      const best = new Map<number, { head: HeadMarkup; a: Point; b: Point; d: number }>();
      for (const f of mine) {
        const set = root(at.findIndex((x) => x.h === f.head));
        if (done.has(set)) continue;
        for (const sign of [1, -1]) {
          const way = { x: dir.x * sign, y: dir.y * sign };
          const d = wallAhead(lines, f.p, way, FAR_REACH * f.max);
          if (d === null || d < MIN || d >= (best.get(set)?.d ?? Infinity) - 1) continue;
          // Far off, only in the open: none is better than one through the rooms between (founder review 2026-12-24).
          if (d > f.max && !openTo(lines, f.p, way, d)) continue;
          best.set(set, { head: f.head, a: f.p, b: { x: f.p.x + way.x * d, y: f.p.y + way.y * d }, d });
        }
      }
      for (const { head, a, b } of best.values()) out.push({ head, a, b });
    }
  return out;
}

/** `m` from its head now at `c` (mm): straight to the same wall; null when the head is on or past it. */
function from(m: WallDimension, c: Point, s: PageScale): WallDimension | null {
  const { b, dir } = lineOf(m, s);
  const d = (b.x - c.x) * dir.x + (b.y - c.y) * dir.y;
  return d < MIN ? null : { ...m, points: pointsOf(c, { x: c.x + dir.x * d, y: c.y + dir.y * d }, s) };
}

/** `m` with its wall end dragged to `to` (page points): kept on its line, and put onto the nearest of `stops` (mm from the head) within `near` (mm). */
export function withWallEnd(m: WallDimension, to: Point, stops: readonly number[], near: number, s: PageScale): WallDimension {
  const { a, dir } = lineOf(m, s);
  const p = toMm(to, s);
  let d = (p.x - a.x) * dir.x + (p.y - a.y) * dir.y;
  let best = near;
  const free = d;
  for (const stop of stops) {
    if (Math.abs(stop - free) > best) continue;
    best = Math.abs(stop - free);
    d = stop;
  }
  if (Math.abs(d) < MIN) d = d < 0 ? -MIN : MIN;
  return { ...m, points: pointsOf(a, { x: a.x + dir.x * d, y: a.y + dir.y * d }, s) };
}

/** Where the wall distances go when heads change from `before` to `after` (a head not in `after` is gone): the changed ones, null for those that go. */
export function wallsFollowing(before: readonly Markup[], after: readonly Markup[], walls: readonly Markup[], scaleOf: ScaleOf): Map<string, WallDimension | null> {
  const out = new Map<string, WallDimension | null>();
  const mine = walls.filter(isWallDimension).filter((w) => !w.locked);
  if (mine.length === 0) return out;
  const now = new Map(after.map((m) => [m.id, m]));
  const moved = before.filter(isHead).filter((h) => {
    const n = now.get(h.id);
    if (!n || !isHead(n)) return true;
    const [p, q] = [headCentre(h), headCentre(n)];
    return p.x !== q.x || p.y !== q.y;
  });
  if (moved.length === 0) return out;
  for (const w of mine) {
    const s = scaleOf(w.pageId);
    const head = s ? headOfWall(w, moved, s) : null;
    if (!s || !head) continue;
    const n = now.get(head.id);
    out.set(w.id, n && isHead(n) ? from(w, toMm(headCentre(n), s), s) : null);
  }
  return out;
}

/** `op` with the wall distances of the heads it moves or deletes following them, as one undo step. Other ops are returned as they are. */
export function withWallEffects(op: DocOp, markups: readonly Markup[], scaleOf: ScaleOf): DocOp {
  const parts = opParts(op);
  const own = new Set<string>();
  const before: Markup[] = [];
  const after: Markup[] = [];
  for (const o of parts) {
    if (o.kind === "markups.update") {
      before.push(...o.before);
      after.push(...o.after);
    } else if (o.kind === "markups.remove") before.push(...o.markups);
  }
  if (!before.some(isHead)) return op;
  before.forEach((m) => own.add(m.id));
  const walls = markups.filter((m) => isWallDimension(m) && !own.has(m.id));
  const follow = wallsFollowing(before, after, walls, scaleOf);
  if (follow.size === 0) return op;

  const documentId = op.documentId;
  const changed = walls.filter((w) => follow.get(w.id));
  const gone = new Set(walls.filter((w) => follow.get(w.id) === null).map((w) => w.id));
  const ops: SimpleDocOp[] = [];
  if (changed.length > 0) ops.push({ kind: "markups.update", documentId, before: changed, after: changed.map((w) => follow.get(w.id)!) });
  const removes = parts.filter((o) => o.kind === "markups.remove");
  if (gone.size === 0) return { kind: "compound", documentId, ops: [...ops, ...parts] };
  // One removal, its places in the list taken before anything goes.
  for (const o of removes) o.markups.forEach((m) => gone.add(m.id));
  const at: number[] = [];
  const removed: Markup[] = [];
  markups.forEach((m, i) => {
    if (!gone.has(m.id)) return;
    at.push(i);
    removed.push(m);
  });
  const remove: SimpleDocOp = { kind: "markups.remove", documentId, markups: removed, at };
  const rest = parts.filter((o) => o.kind !== "markups.remove");
  ops.push(...rest.filter((o) => o.kind !== "markups.add"), remove, ...rest.filter((o) => o.kind === "markups.add"));
  return ops.length === 1 ? ops[0] : { kind: "compound", documentId, ops };
}

/**
 * `op` with the wall distances of the heads it takes into a room outlined round them taken away, as one
 * undo step (founder review 2026-12-24: two sets of figures, not always the same): the room's outline is
 * where its walls are, and its own figures are measured to it. Other ops are returned as they are.
 */
export function withRoomWalls(op: DocOp, markups: readonly Markup[], scaleOf: ScaleOf): DocOp {
  const joined: HeadMarkup[] = [];
  for (const o of opParts(op)) {
    if (o.kind !== "markups.update") continue;
    const was = new Map(o.before.map((m) => [m.id, m]));
    for (const m of o.after) {
      const b = was.get(m.id);
      if (!isHead(m) || !b || !isHead(b) || b.head.zoneId === m.head.zoneId || !m.head.zoneId) continue;
      const [p, q] = [headCentre(b), headCentre(m)];
      if (p.x === q.x && p.y === q.y) joined.push(m);
    }
  }
  if (joined.length === 0) return op;
  const at: number[] = [];
  const removed: Markup[] = [];
  markups.forEach((m, i) => {
    if (!isWallDimension(m) || m.locked) return;
    const s = scaleOf(m.pageId);
    if (!s || !headOfWall(m, joined, s)) return;
    at.push(i);
    removed.push(m);
  });
  if (removed.length === 0) return op;
  return { kind: "compound", documentId: op.documentId, ops: [...opParts(op), { kind: "markups.remove", documentId: op.documentId, markups: removed, at }] };
}

/** Whether `own`, a head's stored wall distance, says what `other`, a room's figure to a wall, does: the same way, from the same head, or to the same wall from one in line with it. */
export function sameWallFigure(own: { a: Point; b: Point; head: string }, other: { a: Point; b: Point; head: string }): boolean {
  const [u, v] = [own, other].map(({ a, b }) => {
    const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (b.x - a.x) / d, y: (b.y - a.y) / d, d };
  });
  if (u.x * v.x + u.y * v.y < Math.cos(Math.PI / 18)) return false;
  if (own.head === other.head) return true;
  return Math.abs((other.a.x - own.a.x) * u.x + (other.a.y - own.a.y) * u.y) <= IN_LINE && Math.abs(u.d - v.d) <= MIN;
}

/** `markups` with every wall distance over its head's maximum drawn as a broken rule. */
export function wallsChecked(markups: readonly Markup[], heads: readonly HeadMarkup[], ruleOf: (h: HeadMarkup) => HazardRule | null, scaleOf: ScaleOf): readonly Markup[] {
  if (!markups.some(isWallDimension)) return markups;
  return markups.map((m) => {
    if (!isWallDimension(m)) return m;
    const s = scaleOf(m.pageId);
    const head = s ? headOfWall(m, heads, s) : null;
    const rule = head ? ruleOf(head) : null;
    if (!s || !head || !rule) return m;
    const { a, d, dir } = lineOf(m, s);
    if (d <= rule.Wmax * 1000 + 1) return m;
    // Another head between it and the wall covers up to the wall: this one only sets the head out.
    const between = heads.some((h) => {
      if (h === head || h.pageId !== m.pageId) return false;
      const c = toMm(headCentre(h), s);
      const u = (c.x - a.x) * dir.x + (c.y - a.y) * dir.y;
      return u > MIN && u < d && Math.abs((c.y - a.y) * dir.x - (c.x - a.x) * dir.y) <= BETWEEN * rule.Smax * 1000;
    });
    if (between) return m;
    return { ...m, style: { ...m.style, color: BAD_DIMENSION_STYLE.color, width: BAD_DIMENSION_STYLE.width } };
  });
}
