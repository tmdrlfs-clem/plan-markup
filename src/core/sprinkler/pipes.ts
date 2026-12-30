/**
 * Pipes with heads (founder 2026-12-22): the designer draws a pipe and heads come up along it at the
 * chosen spacing. A pipe is a line markup flagged `pipe`; a head is on a pipe when its centre lies on
 * the line, so nothing has to be kept in step when either is copied, pasted, undone or saved.
 *
 * A pipe and its heads act as one: moved, copied and deleted together. Pulling one end keeps the heads
 * where they are from the other end: heads come up on the new length at the pipe's spacing, and those
 * past a shortened end go. A head placed or dropped near a pipe goes onto it; a head pulled away is
 * off it. A pipe that connects heads beside it (connections.ts) brings up none of its own.
 * Lengths are mm on the calibrated page. Framework-free.
 */
import type { DocOp, SimpleDocOp } from "@/core/commands/ops";
import { uuidv7 } from "@/core/ids/uuid";
import { translateMarkup, type Point } from "@/core/markup/geometry";
import type { Markup, MarkupStyle, PipeConnect, PipeMeta } from "@/core/schema/markup";

import { HEAD_DIAMETER_MM, headCentre, isHead, manualHead, toMm, toPage, type HeadMarkup, type HeadOf, type PageScale } from "./heads";
import type { HazardClass } from "./rules/hazard";

export type PipeMarkup = Extract<Markup, { type: "line" }> & { pipe: PipeMeta };

export const PIPE_STYLE: MarkupStyle = { color: "#e53935", width: 1.5, fontSize: 10 };
export const PIPE_SUBJECT = "Sprinkler pipe";
/** A head this near a pipe's line (mm) is on it. */
export const ON_PIPE_MM = 30;
/** A head placed or dropped this near a pipe (mm: the line runs through its symbol) goes onto it. */
export const PIPE_REACH_MM = HEAD_DIAMETER_MM / 2;
/** The most heads one pipe is given. */
const MAX_PIPE_HEADS = 500;
/** Lengths within this (mm) are the same length. */
const SAME = 1;

export function isPipe(m: Markup): m is PipeMarkup {
  return m.type === "line" && m.pipe !== undefined;
}

/** `connect`: the pipe joins the heads beside it and gets none of its own. */
export type PipeRun = { spacing: number; first: number; connect?: PipeConnect };

/** Where heads go along a pipe `length` long: `first` from its start, then every `spacing`; what is left at the end gets none. */
export function pipePositions(length: number, { spacing, first }: PipeRun): number[] {
  const out: number[] = [];
  if (!(spacing > 0) || first < 0) return out;
  for (let i = 0; i < MAX_PIPE_HEADS; i++) {
    const t = first + i * spacing;
    if (t > length + SAME) break;
    out.push(Math.min(t, length));
  }
  return out;
}

const along = (a: Point, b: Point, t: number): Point => {
  const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: a.x + ((b.x - a.x) * t) / L, y: a.y + ((b.y - a.y) * t) / L };
};

/** A pipe's ends and length in mm. */
export function pipeLine(p: PipeMarkup, s: PageScale): { a: Point; b: Point; length: number } {
  const a = toMm(p.points[0], s);
  const b = toMm(p.points[1], s);
  return { a, b, length: Math.hypot(b.x - a.x, b.y - a.y) };
}

/** `p` against the segment a–b: how far along it the nearest point is, that point, and the distance to it. */
export function nearestOn(a: Point, b: Point, p: Point): { t: number; at: Point; d: number } {
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  const t = L > 0 ? Math.max(0, Math.min(L, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / L)) : 0;
  const at = along(a, b, t);
  return { t, at, d: Math.hypot(p.x - at.x, p.y - at.y) };
}

/** The heads on `pipe`, from its start, and how far along each is (mm). */
export function headsOnPipe(pipe: PipeMarkup, markups: readonly Markup[], s: PageScale): { head: HeadMarkup; t: number }[] {
  const { a, b } = pipeLine(pipe, s);
  const out: { head: HeadMarkup; t: number }[] = [];
  for (const m of markups) {
    if (!isHead(m) || m.pageId !== pipe.pageId) continue;
    const n = nearestOn(a, b, toMm(headCentre(m), s));
    if (n.d <= ON_PIPE_MM) out.push({ head: m, t: n.t });
  }
  return out.sort((x, y) => x.t - y.t);
}

/** `p` (page points) put onto the nearest pipe of its page within reach, else `p` itself. */
export function ontoPipe(p: Point, pipes: readonly PipeMarkup[], s: PageScale): Point {
  const at = toMm(p, s);
  let best: { d: number; at: Point } | null = null;
  for (const pipe of pipes) {
    const { a, b } = pipeLine(pipe, s);
    const n = nearestOn(a, b, at);
    if (n.d <= PIPE_REACH_MM && (!best || n.d < best.d)) best = n;
  }
  return best ? toPage(best.at, s) : p;
}

/** How far to move heads whose lead head is at `from` (page points) when dragged by `d`: onto a pipe within its reach, else `d`. */
export function ontoPipeDelta(from: Point, d: Point, pipes: readonly PipeMarkup[], s: PageScale): Point {
  const to = { x: from.x + d.x, y: from.y + d.y };
  const at = ontoPipe(to, pipes, s);
  return at === to ? d : { x: at.x - from.x, y: at.y - from.y };
}

/**
 * The pipe from `from` to `to` (page points) and its heads, for `hazard`; the pipe first, so the heads
 * are drawn over it. No head comes up where one of `there` already is (a pipe that runs on from another).
 * `of`: what the heads are (on exposed pipe).
 */
export function pipeWithHeads(
  from: Point,
  to: Point,
  pageId: string,
  run: PipeRun,
  hazard: HazardClass,
  s: PageScale,
  createdAt: string,
  there: readonly HeadMarkup[] = [],
  newId: () => string = uuidv7,
  of: HeadOf = {},
): [PipeMarkup, ...HeadMarkup[]] {
  const pipe: PipeMarkup = { id: newId(), pageId, createdAt, type: "line", style: PIPE_STYLE, subject: PIPE_SUBJECT, points: [from, to], pipe: { spacing: run.spacing, ...(run.connect ? { connect: run.connect } : {}) } };
  if (run.connect) return [pipe];
  const { a, b, length } = pipeLine(pipe, s);
  const taken = there.filter((h) => h.pageId === pageId).map((h) => toMm(headCentre(h), s));
  const free = pipePositions(length, run)
    .map((t) => along(a, b, t))
    .filter((p) => !taken.some((q) => Math.hypot(p.x - q.x, p.y - q.y) <= PIPE_REACH_MM));
  return [pipe, ...free.map((p) => manualHead(p, pageId, null, hazard, s, newId(), createdAt, of))];
}

export type ScaleOf = (pageId: string) => PageScale | null;

/** The heads of the pipes among `ids` that are not themselves in it: what a move, copy or delete of a pipe takes along. */
export function pipeHeadIds(ids: readonly string[], markups: readonly Markup[], scaleOf: ScaleOf): string[] {
  const wanted = new Set(ids);
  const out = new Set<string>();
  for (const m of markups) {
    if (!wanted.has(m.id) || !isPipe(m)) continue;
    const s = scaleOf(m.pageId);
    if (s) for (const { head } of headsOnPipe(m, markups, s)) if (!wanted.has(head.id)) out.add(head.id);
  }
  return [...out];
}

const samePoint = (p: Point, q: Point) => p.x === q.x && p.y === q.y;

/**
 * What an edit does to the pipes and heads it touches: heads that follow a changed pipe (`before` →
 * `after`), those that come up on its new length (`added`) and those left past its end (`dropped`).
 */
export type PipeEffects = { before: Markup[]; after: Markup[]; added: HeadMarkup[]; dropped: HeadMarkup[] };

export function pipeEffects(before: readonly Markup[], after: readonly Markup[], markups: readonly Markup[], scaleOf: ScaleOf, newId: () => string = uuidv7): PipeEffects {
  const out: PipeEffects = { before: [...before], after: [...after], added: [], dropped: [] };
  const was = new Map(before.map((m) => [m.id, m]));
  const taken = new Set(before.map((m) => m.id));

  for (const p of after) {
    const q = was.get(p.id);
    if (!isPipe(p) || !q || !isPipe(q) || (samePoint(p.points[0], q.points[0]) && samePoint(p.points[1], q.points[1]))) continue;
    const s = scaleOf(p.pageId);
    if (!s) continue;
    const old = pipeLine(q, s);
    const now = pipeLine(p, s);
    // Heads keep their distance from the end that stayed (the start, when both moved).
    const fromEnd = samePoint(p.points[1], q.points[1]);
    const [a, b] = fromEnd ? [now.b, now.a] : [now.a, now.b];
    const heads = headsOnPipe(q, markups, s)
      .map(({ head, t }) => ({ head, t: fromEnd ? old.length - t : t }))
      .sort((x, y) => x.t - y.t);
    for (const { head, t } of heads) {
      if (taken.has(head.id) || head.locked) continue;
      taken.add(head.id);
      if (t > now.length + SAME) {
        out.dropped.push(head);
        continue;
      }
      out.before.push(head);
      out.after.push(moveTo(head, along(a, b, Math.min(t, now.length)), s));
    }
    const last = heads[heads.length - 1];
    if (!last || p.pipe.connect || now.length <= old.length + SAME) continue;
    for (let t = last.t + p.pipe.spacing, i = 0; t <= now.length + SAME && i < MAX_PIPE_HEADS; t += p.pipe.spacing, i++)
      if (t > old.length + SAME) out.added.push({ ...moveTo(last.head, along(a, b, Math.min(t, now.length)), s), id: newId() });
  }
  return out;
}

function moveTo(h: HeadMarkup, mm: Point, s: PageScale): HeadMarkup {
  const c = headCentre(h);
  const to = toPage(mm, s);
  return translateMarkup(h, { x: to.x - c.x, y: to.y - c.y });
}

/** `op` with what it does to pipes' heads made part of it, so it is one undo step. Other ops are returned as they are. */
export function withPipeEffects(op: DocOp, markups: readonly Markup[], scaleOf: ScaleOf): DocOp {
  if (op.kind !== "markups.update" || !op.after.some(isPipe)) return op;
  const e = pipeEffects(op.before, op.after, markups, scaleOf);
  if (e.before.length === op.before.length && e.added.length === 0 && e.dropped.length === 0) return op;
  const ops: SimpleDocOp[] = [{ ...op, before: e.before, after: e.after }];
  if (e.dropped.length > 0) {
    const gone = new Set(e.dropped.map((h) => h.id));
    const at: number[] = [];
    const removed: Markup[] = [];
    markups.forEach((m, i) => {
      if (!gone.has(m.id)) return;
      at.push(i);
      removed.push(m);
    });
    ops.push({ kind: "markups.remove", documentId: op.documentId, markups: removed, at });
  }
  if (e.added.length > 0) ops.push({ kind: "markups.add", documentId: op.documentId, markups: e.added });
  return ops.length === 1 ? ops[0] : { kind: "compound", documentId: op.documentId, ops };
}
