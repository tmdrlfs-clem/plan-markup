/**
 * Heads joined to a pipe beside them (founder 2026-12-23): the designer places the heads, then draws
 * the pipe, and every head within the pipe's reach that is on no pipe joins the nearest one, by a
 * flexible hose (a curve) or a straight branch pipe. A pipe that takes its heads one by one
 * (`connect.each`, founder 2026-12-30) joins only those joined by hand (`head.flexi`). A connection is worked out from where the head
 * and the pipe are and never stored: a head dragged out of reach comes off, one dragged near joins,
 * and copying, undo and saving need nothing kept in step. Lengths mm. Framework-free.
 */
import type { Point } from "@/core/markup/geometry";
import type { Markup, MarkupStyle, PipeConnect } from "@/core/schema/markup";

import { headCentre, toMm, toPage, type HeadMarkup, type PageScale } from "./heads";
import { headsOnPipe, nearestOn, pipeLine, type PipeMarkup } from "./pipes";

export const CONNECTION_STYLE: MarkupStyle = { color: "#e53935", width: 1, fontSize: 10 };
export const CONNECTION_SUBJECTS: Record<PipeConnect["kind"], string> = { flexi: "Flexi hose", branch: "Branch pipe" };

/** The straight pieces a flexi's curve is drawn with. */
const CURVE_PIECES = 16;
/** A flexi leaves the pipe this part of the head's distance away from square to it, so it can bend. */
const TAP_SHARE = 0.6;
/** Nearer the pipe's own line than this (mm), a head past its end is joined straight. */
const IN_LINE = 50;

/** `t`: how far along the pipe the head is, square to it (mm from its start; under 0 or over its length: past an end). `side`: how far off the pipe's line it is, to its left (mm; negative: right). `line`: the hose or branch from the pipe to the head (mm). */
export type Connection = { pipe: PipeMarkup; head: HeadMarkup; kind: PipeConnect["kind"]; t: number; side: number; line: Point[] };

/** The hose from the pipe a–b (`length` long) to the head at `c`: square off the pipe a little to one side of the head, then round to it. */
function flexi(a: Point, dir: Point, length: number, t: number, side: number, c: Point): Point[] {
  const at = (u: number): Point => ({ x: a.x + dir.x * u, y: a.y + dir.y * u });
  const foot = Math.max(0, Math.min(length, t));
  if (Math.abs(side) < IN_LINE) return [at(foot), c];
  // Off toward the longer stretch of pipe, as far as there is pipe.
  const off = TAP_SHARE * Math.abs(side);
  const tap = Math.max(0, Math.min(length, t > length / 2 ? t - off : t + off));
  const p0 = at(tap);
  const p1 = { x: p0.x - dir.y * side * 0.75, y: p0.y + dir.x * side * 0.75 };
  const p2 = { x: c.x - dir.x * (t - tap) * 0.75, y: c.y - dir.y * (t - tap) * 0.75 };
  return Array.from({ length: CURVE_PIECES + 1 }, (_, i) => {
    const u = i / CURVE_PIECES;
    const v = 1 - u;
    const mix = (k: "x" | "y") => v * v * v * p0[k] + 3 * v * v * u * p1[k] + 3 * v * u * u * p2[k] + u * u * u * c[k];
    return { x: mix("x"), y: mix("y") };
  });
}

/** The connections of `heads` to `pipes` (one page's): each head on no pipe to the nearest pipe that takes it and reaches it. */
export function connectionsOf(pipes: readonly PipeMarkup[], heads: readonly HeadMarkup[], s: PageScale): Connection[] {
  const joining = pipes.filter((p) => p.pipe.connect).map((pipe) => ({ pipe, connect: pipe.pipe.connect!, ...pipeLine(pipe, s) }));
  if (joining.length === 0) return [];
  const onPipe = new Set(pipes.flatMap((p) => headsOnPipe(p, heads, s).map((h) => h.head.id)));
  const out: Connection[] = [];
  for (const head of heads) {
    if (onPipe.has(head.id)) continue;
    const c = toMm(headCentre(head), s);
    let best: { d: number; at: Point; run: (typeof joining)[number] } | null = null;
    for (const run of joining) {
      if (run.pipe.pageId !== head.pageId || run.length === 0 || (run.connect.each && !head.head.flexi)) continue;
      const n = nearestOn(run.a, run.b, c);
      if (n.d <= run.connect.reach && (!best || n.d < best.d)) best = { d: n.d, at: n.at, run };
    }
    if (!best) continue;
    const { pipe, connect, a, b, length } = best.run;
    const dir = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    const t = (c.x - a.x) * dir.x + (c.y - a.y) * dir.y;
    const side = (c.y - a.y) * dir.x - (c.x - a.x) * dir.y;
    out.push({ pipe, head, kind: connect.kind, t, side, line: connect.kind === "branch" ? [best.at, c] : flexi(a, dir, length, t, side, c) });
  }
  return out;
}

const connectionId = (n: number) => `00000000-0000-7000-a000-${n.toString(16).padStart(12, "0")}`;

/** `connections` as markups (ids from `firstId` up; never stored): on the pipe's layer, drawn under the heads. */
export function connectionMarkups(connections: readonly Connection[], s: PageScale, firstId = 0): Markup[] {
  return connections.map(({ pipe, kind, line }, i) => {
    const points = line.map((p) => toPage(p, s));
    const base = {
      id: connectionId(firstId + i),
      pageId: pipe.pageId,
      createdAt: pipe.createdAt,
      style: { ...CONNECTION_STYLE, color: pipe.style.color },
      subject: CONNECTION_SUBJECTS[kind],
      ...(pipe.layerId ? { layerId: pipe.layerId } : {}),
    };
    return points.length === 2 ? { ...base, type: "line" as const, points: [points[0], points[1]] as [Point, Point] } : { ...base, type: "polyline" as const, points };
  });
}
