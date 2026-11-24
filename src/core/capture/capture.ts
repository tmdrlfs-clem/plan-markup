// Capture (founder 2026-11-24, as Revu's Capture): the drawing's own linework,
// fills and text inside a box dragged on the sheet become markups with a
// transparent background, in their own colours and line widths, as one group,
// so they can be pasted, recoloured and added to the Tool Chest like any
// markup. A box with no vector content (a scan) is captured as an image of
// that part of the sheet instead. Framework-free.
//
// The paths come from pdf.js's operator list, read as for snapping
// (core/snap/extract.ts: the transform stack, form XObjects, Béziers
// flattened, text and clip-only paths skipped), with the paint state kept
// too: stroke and fill colours, line width and dash. A stroke is cut to the
// box (pieces of it that cross the box stay as open polylines); a filled
// shape is clipped to the box as a polygon. White fills are kept (a
// wipeout in a symbol hides what is under it there too).

import type { Markup, MarkupStyle } from "@/core/schema/markup";
import { MAX_POLYLINE_POINTS } from "@/core/schema/markup";
import { PATH_OP, type SnapOps } from "@/core/snap/extract";

export type Point = { x: number; y: number };
/** A box in PDF user space (points, y up). */
export type Box = { x0: number; y0: number; x1: number; y1: number };

/** pdf.js OPS codes the capture needs on top of snapping's (pass pdf.js's OPS table). */
export type CaptureOps = SnapOps & { setLineWidth: number; setDash: number };

export type CapturedPath = {
  points: Point[];
  /** The first point closes it (a polygon). */
  closed: boolean;
  /** "#rrggbb", or null when not stroked. */
  stroke: string | null;
  /** "#rrggbb", or null when not filled. */
  fill: string | null;
  /** Line width in points (under the transform). */
  width: number;
  dash?: number[];
};

/** A text run of the page inside the box: its box corners in user space (bottom-left, bottom-right, top-right, top-left). */
export type CapturedText = { str: string; quad: readonly [Point, Point, Point, Point]; fontSize: number };

/** The most markups one capture makes (a whole dense sheet is not a sensible capture). */
export const MAX_CAPTURE_MARKUPS = 5000;
const CURVE_TOLERANCE = 0.1;
const MAX_CURVE_PIECES = 64;
/** A zero-width PDF line is the thinnest the device draws. */
const HAIRLINE_PT = 0.25;
const EPS = 1e-9;

type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

function concat(m: Matrix, n: readonly number[]): Matrix {
  return [
    n[0] * m[0] + n[1] * m[2],
    n[0] * m[1] + n[1] * m[3],
    n[2] * m[0] + n[3] * m[2],
    n[2] * m[1] + n[3] * m[3],
    n[4] * m[0] + n[5] * m[2] + m[4],
    n[4] * m[1] + n[5] * m[3] + m[5],
  ];
}

/** pdf.js colour (hex string in 6.4; [r, g, b] 0–255 in older builds) as "#rrggbb"; null when unreadable. */
export function hexOf(color: unknown): string | null {
  if (typeof color === "string") {
    const m = /^#?([0-9a-f]{6})$/i.exec(color.trim());
    return m ? `#${m[1].toLowerCase()}` : null;
  }
  if (Array.isArray(color) && color.length >= 3 && color.slice(0, 3).every((v) => typeof v === "number")) {
    return `#${color
      .slice(0, 3)
      .map((v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"))
      .join("")}`;
  }
  return null;
}

type Paint = { stroke: string; fill: string; width: number; dash: number[] | null };

/** One painted subpath, flattened, in user space. */
type Subpath = { points: Point[]; closed: boolean };

/**
 * Reads the painted paths of a page (pdf.js `getOperatorList()`) that reach
 * into `box`, cut to it. `truncated`: more than MAX_CAPTURE_MARKUPS.
 */
export function capturePaths(fnArray: ArrayLike<number>, argsArray: ArrayLike<unknown>, ops: CaptureOps, box: Box): { paths: CapturedPath[]; truncated: boolean } {
  const paths: CapturedPath[] = [];
  let truncated = false;
  let ctm: Matrix = IDENTITY;
  let paint: Paint = { stroke: "#000000", fill: "#000000", width: 1, dash: null };
  const stack: { ctm: Matrix; paint: Paint }[] = [];
  let inText = 0;

  for (let i = 0; i < fnArray.length && !truncated; i++) {
    const fn = fnArray[i];
    const args = argsArray[i] as unknown[] | null;
    if (fn === ops.save) stack.push({ ctm, paint });
    else if (fn === ops.restore) ({ ctm, paint } = stack.pop() ?? { ctm: IDENTITY, paint });
    else if (fn === ops.transform) {
      if (args) ctm = concat(ctm, args as number[]);
    } else if (fn === ops.paintFormXObjectBegin) {
      stack.push({ ctm, paint });
      const m = args?.[0] as number[] | null | undefined;
      if (m && m.length === 6) ctm = concat(ctm, m);
    } else if (fn === ops.paintFormXObjectEnd) ({ ctm, paint } = stack.pop() ?? { ctm: IDENTITY, paint });
    else if (fn === ops.setStrokeRGBColor) paint = { ...paint, stroke: hexOf(args?.[0] ?? args) ?? paint.stroke };
    else if (fn === ops.setFillRGBColor) paint = { ...paint, fill: hexOf(args?.[0] ?? args) ?? paint.fill };
    else if (fn === ops.setLineWidth) {
      const w = Number(args?.[0]);
      if (Number.isFinite(w) && w >= 0) paint = { ...paint, width: w };
    } else if (fn === ops.setDash) {
      const d = args?.[0];
      paint = { ...paint, dash: Array.isArray(d) && d.length > 0 && d.every((v) => Number.isFinite(v) && v >= 0) && d.some((v) => v > 0) ? (d as number[]) : null };
    } else if (fn === ops.beginText) inText++;
    else if (fn === ops.endText) inText = Math.max(0, inText - 1);
    else if (fn === ops.constructPath && args && inText === 0) {
      const op = args[0] as number;
      const stroked = op === ops.stroke || op === ops.closeStroke || op === ops.fillStroke || op === ops.eoFillStroke || op === ops.closeFillStroke || op === ops.closeEOFillStroke;
      const filled = op === ops.fill || op === ops.eoFill || op === ops.fillStroke || op === ops.eoFillStroke || op === ops.closeFillStroke || op === ops.closeEOFillStroke;
      if (!stroked && !filled) continue;
      const data = (args[1] as unknown[] | undefined)?.[0];
      if (!data || typeof (data as ArrayLike<number>).length !== "number") continue;
      const closeAll = op === ops.closeStroke || op === ops.closeFillStroke || op === ops.closeEOFillStroke;
      const scale = Math.sqrt(Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2]));
      const width = Math.max(HAIRLINE_PT, Math.min(144, paint.width * scale));
      const dash = paint.dash ? paint.dash.slice(0, 8).map((v) => Math.min(144, v * scale)) : undefined;
      for (const sub of readSubpaths(data as ArrayLike<number>, ctm)) {
        if (closeAll) sub.closed = true;
        if (filled && sub.points.length >= 3) {
          const clipped = clipPolygon(sub.points, box);
          if (clipped.length >= 3) {
            const inside = sub.points.every((p) => contains(box, p));
            // A shape both filled and stroked, wholly inside: one polygon with both. Cut: the fill here, the cut stroke below.
            paths.push({ points: clipped, closed: true, fill: paint.fill, stroke: stroked && inside ? paint.stroke : null, width, ...(stroked && inside && dash ? { dash } : {}) });
            if (stroked && inside) continue;
          }
        }
        if (stroked) {
          for (const piece of clipPolyline(sub.points, sub.closed, box)) {
            paths.push({ points: piece.points, closed: piece.closed, stroke: paint.stroke, fill: null, width, ...(dash ? { dash } : {}) });
          }
        }
      }
      if (paths.length > MAX_CAPTURE_MARKUPS) {
        paths.length = MAX_CAPTURE_MARKUPS;
        truncated = true;
      }
    }
  }
  return { paths, truncated };
}

/** The subpaths of one pdf.js path (DrawOPS data) under `m`, curves flattened. */
function readSubpaths(d: ArrayLike<number>, m: Matrix): Subpath[] {
  const X = (x: number, y: number) => m[0] * x + m[2] * y + m[4];
  const Y = (x: number, y: number) => m[1] * x + m[3] * y + m[5];
  const out: Subpath[] = [];
  let cur: Subpath | null = null;
  let cx = 0;
  let cy = 0;
  for (let j = 0; j < d.length; ) {
    const op = d[j++];
    if (op === PATH_OP.moveTo) {
      cx = X(d[j], d[j + 1]);
      cy = Y(d[j], d[j + 1]);
      j += 2;
      cur = { points: [{ x: cx, y: cy }], closed: false };
      out.push(cur);
    } else if (op === PATH_OP.lineTo) {
      cx = X(d[j], d[j + 1]);
      cy = Y(d[j], d[j + 1]);
      j += 2;
      cur?.points.push({ x: cx, y: cy });
    } else if (op === PATH_OP.curveTo || op === PATH_OP.quadraticCurveTo) {
      let p: number[];
      if (op === PATH_OP.curveTo) {
        p = [cx, cy, X(d[j], d[j + 1]), Y(d[j], d[j + 1]), X(d[j + 2], d[j + 3]), Y(d[j + 2], d[j + 3]), X(d[j + 4], d[j + 5]), Y(d[j + 4], d[j + 5])];
        j += 6;
      } else {
        const qx = X(d[j], d[j + 1]);
        const qy = Y(d[j], d[j + 1]);
        const ex = X(d[j + 2], d[j + 3]);
        const ey = Y(d[j + 2], d[j + 3]);
        j += 4;
        p = [cx, cy, cx + (2 / 3) * (qx - cx), cy + (2 / 3) * (qy - cy), ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey), ex, ey];
      }
      const n = curvePieces(p);
      for (let k = 1; k <= n; k++) {
        const t = k / n;
        const u = 1 - t;
        const a = u * u * u;
        const b = 3 * u * u * t;
        const c = 3 * u * t * t;
        const e = t * t * t;
        cur?.points.push({ x: a * p[0] + b * p[2] + c * p[4] + e * p[6], y: a * p[1] + b * p[3] + c * p[5] + e * p[7] });
      }
      cx = p[6];
      cy = p[7];
    } else if (op === PATH_OP.closePath) {
      if (cur) {
        cur.closed = true;
        const start = cur.points[0];
        cx = start.x;
        cy = start.y;
      }
    } else {
      break; // An opcode this version does not know.
    }
  }
  return out
    .map((s) => ({ ...s, points: s.points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y)) }))
    .map((s) => ({ ...s, points: dedupe(s.points) }))
    .filter((s) => s.points.length >= 2);
}

function curvePieces(p: readonly number[]): number {
  const ddx = Math.max(Math.abs(p[0] - 2 * p[2] + p[4]), Math.abs(p[2] - 2 * p[4] + p[6]));
  const ddy = Math.max(Math.abs(p[1] - 2 * p[3] + p[5]), Math.abs(p[3] - 2 * p[5] + p[7]));
  const n = Math.ceil(Math.sqrt((0.75 * Math.hypot(ddx, ddy)) / CURVE_TOLERANCE));
  return Math.min(MAX_CURVE_PIECES, Math.max(1, Number.isFinite(n) ? n : MAX_CURVE_PIECES));
}

function dedupe(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || Math.abs(last.x - p.x) > 1e-6 || Math.abs(last.y - p.y) > 1e-6) out.push(p);
  }
  // A closed shape that repeats its start at the end.
  if (out.length > 2 && Math.abs(out[0].x - out[out.length - 1].x) < 1e-6 && Math.abs(out[0].y - out[out.length - 1].y) < 1e-6) out.pop();
  return out;
}

const contains = (b: Box, p: Point) => p.x >= b.x0 - EPS && p.x <= b.x1 + EPS && p.y >= b.y0 - EPS && p.y <= b.y1 + EPS;

/** The part of segment a→b inside `box` as parameters [t0, t1] (Liang–Barsky), or null. */
function clipSegment(a: Point, b: Point, box: Box): [number, number] | null {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const [p, q] of [
    [-dx, a.x - box.x0],
    [dx, box.x1 - a.x],
    [-dy, a.y - box.y0],
    [dy, box.y1 - a.y],
  ] as const) {
    if (Math.abs(p) < EPS) {
      if (q < -EPS) return null;
    } else {
      const r = q / p;
      if (p < 0) t0 = Math.max(t0, r);
      else t1 = Math.min(t1, r);
    }
  }
  return t0 <= t1 + EPS ? [t0, Math.min(1, Math.max(t0, t1))] : null;
}

const lerp = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** A stroke cut to `box`: the shape itself when wholly inside, else its pieces inside as open polylines. */
export function clipPolyline(points: readonly Point[], closed: boolean, box: Box): { points: Point[]; closed: boolean }[] {
  if (points.every((p) => contains(box, p))) return [{ points: [...points], closed: closed && points.length >= 3 }];
  const ring = closed ? [...points, points[0]] : points;
  const pieces: Point[][] = [];
  let cur: Point[] | null = null;
  for (let i = 0; i + 1 < ring.length; i++) {
    const a = ring[i];
    const b = ring[i + 1];
    const t = clipSegment(a, b, box);
    if (!t) {
      cur = null;
      continue;
    }
    const p = lerp(a, b, t[0]);
    const q = lerp(a, b, t[1]);
    if (!cur || t[0] > EPS) {
      cur = [p];
      pieces.push(cur);
    }
    cur.push(q);
    if (t[1] < 1 - EPS) cur = null;
  }
  // A closed ring cut open: its last piece runs on into its first.
  if (closed && pieces.length > 1) {
    const first = pieces[0];
    const last = pieces[pieces.length - 1];
    const join = last[last.length - 1];
    if (Math.abs(join.x - first[0].x) < 1e-6 && Math.abs(join.y - first[0].y) < 1e-6 && contains(box, ring[0])) {
      pieces.pop();
      pieces[0] = [...last, ...first.slice(1)];
    }
  }
  return pieces.map((p) => ({ points: dedupe(p), closed: false })).filter((p) => p.points.length >= 2 && length(p.points) > 1e-3);
}

function length(points: readonly Point[]): number {
  let l = 0;
  for (let i = 1; i < points.length; i++) l += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  return l;
}

/** A polygon clipped to `box` (Sutherland–Hodgman). */
export function clipPolygon(points: readonly Point[], box: Box): Point[] {
  let out = [...points];
  const edges: [(p: Point) => boolean, (a: Point, b: Point) => Point][] = [
    [(p) => p.x >= box.x0, (a, b) => lerp(a, b, (box.x0 - a.x) / (b.x - a.x))],
    [(p) => p.x <= box.x1, (a, b) => lerp(a, b, (box.x1 - a.x) / (b.x - a.x))],
    [(p) => p.y >= box.y0, (a, b) => lerp(a, b, (box.y0 - a.y) / (b.y - a.y))],
    [(p) => p.y <= box.y1, (a, b) => lerp(a, b, (box.y1 - a.y) / (b.y - a.y))],
  ];
  for (const [inside, cross] of edges) {
    if (out.length === 0) break;
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const a = input[(i + input.length - 1) % input.length];
      const b = input[i];
      if (inside(b)) {
        if (!inside(a)) out.push(cross(a, b));
        out.push(b);
      } else if (inside(a)) out.push(cross(a, b));
    }
  }
  return dedupe(out);
}

/** A text run's share of its box inside `box` decides whether it is captured (more than half its centre line). */
export function textInBox(t: CapturedText, box: Box): boolean {
  const [bl, br, tr, tl] = t.quad;
  const c = { x: (bl.x + br.x + tr.x + tl.x) / 4, y: (bl.y + br.y + tr.y + tl.y) / 4 };
  return contains(box, c) && t.str.trim().length > 0;
}

export type CaptureMarkupsInput = {
  paths: readonly CapturedPath[];
  texts: readonly CapturedText[];
  pageId: string;
  /** Font size and the rest of a markup's style the drawing does not give (the current markup style). */
  style: MarkupStyle;
  now: string;
  uuid: () => string;
};

/**
 * The captured paths and text as markups (lines, polylines, polygons and
 * typewriter text), one group when more than one, all with the subject
 * "Capture". Empty when nothing was captured.
 */
export function captureMarkups({ paths, texts, pageId, style, now, uuid }: CaptureMarkupsInput): Markup[] {
  const out: Markup[] = [];
  const base = (s: Partial<MarkupStyle>) => ({ id: uuid(), pageId, createdAt: now, subject: "Capture", style: plainStyle(style, s) });
  for (const p of paths) {
    const pieces = splitLong(p.points, p.closed);
    const whole = pieces.length === 1;
    for (const points of pieces) {
      if (out.length >= MAX_CAPTURE_MARKUPS) break;
      const dash = p.dash ? { dash: p.dash } : {};
      if (p.fill && whole && points.length >= 3) {
        out.push({ ...base({ color: p.stroke ?? p.fill, width: p.stroke ? p.width : HAIRLINE_PT, fill: p.fill, ...dash }), type: "polygon", points } as Markup);
      } else if (p.closed && whole && points.length >= 3) {
        out.push({ ...base({ color: p.stroke ?? "#000000", width: p.width, ...dash }), type: "polygon", points } as Markup);
      } else if (points.length === 2) {
        out.push({ ...base({ color: p.stroke ?? "#000000", width: p.width, ...dash }), type: "line", points: [points[0], points[1]] } as Markup);
      } else if (points.length > 2) {
        out.push({ ...base({ color: p.stroke ?? "#000000", width: p.width, ...dash }), type: "polyline", points } as Markup);
      }
    }
  }
  for (const t of texts) {
    if (out.length >= MAX_CAPTURE_MARKUPS) break;
    const [bl, br, tr, tl] = t.quad;
    const fontSize = Math.max(1, Math.min(144, t.fontSize > 0 ? t.fontSize : Math.hypot(tl.x - bl.x, tl.y - bl.y)));
    // A typewriter's box: p0→p1 along the line, p0→p3 down it.
    out.push({ ...base({ color: "#000000", width: 1, fontSize }), type: "typewriter", points: [tl, tr, br, bl], text: t.str.trim() } as Markup);
  }
  if (out.length > 1) {
    const groupId = uuid();
    return out.map((m) => ({ ...m, groupId }));
  }
  return out;
}

/** The current style's text settings dropped: a captured line is plain, solid and opaque unless the drawing says otherwise. */
function plainStyle(current: MarkupStyle, s: Partial<MarkupStyle>): MarkupStyle {
  return { color: s.color ?? "#000000", width: s.width ?? 1, fontSize: s.fontSize ?? current.fontSize, ...(s.fill ? { fill: s.fill } : {}), ...(s.dash ? { dash: s.dash } : {}) };
}

/** A polyline longer than a markup may hold, in pieces (overlapping by a point; a long polygon stays one ring when it fits). */
function splitLong(points: Point[], closed: boolean): Point[][] {
  if (points.length <= MAX_POLYLINE_POINTS) return [points];
  const ring = closed ? [...points, points[0]] : points;
  const out: Point[][] = [];
  for (let i = 0; i < ring.length - 1; i += MAX_POLYLINE_POINTS - 1) out.push(ring.slice(i, i + MAX_POLYLINE_POINTS));
  return out;
}
