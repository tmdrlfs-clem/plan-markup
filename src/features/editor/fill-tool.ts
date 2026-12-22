// Dynamic fill (Story 4.10, FR28, NFR5): click inside a room and the fill
// spreads to the drawing's lines (the page's snap linework, core/fill) and the
// page's Length and Polylength measurements (a line across a doorway closes
// it), all at once (founder 2026-12-11: a hold that let go early left a
// pentagon of fill). Shift + drag paints (the spread carries on from it a frame
// at a time), Ctrl + drag erases; Ctrl+Z / Backspace undo a stroke. Enter turns
// the fill into an area markup (the measure painter adds it), its outline on
// the walls it runs along (core/fill/square: a room comes out with its
// corners); Esc, another tool, page or tab discard it. A click whose fill
// reaches the edge of the view has leaked: it is taken back and says how to
// close the room.
//
// Walls (founder 2026-12-10): a drawing's ceiling grid, hatching and services
// are lines too, and every line stops the fill, so a room filled one ceiling
// tile at a time. Alt+click a wall: from then on only lines drawn like it (its
// colour and width) stop the fill on that drawing. Alt+click another kind of
// line to add it (or the same kind again to take it out), Alt+click empty
// paper to stop at every line again. Remembered per drawing on this computer.
//
// The session is the measure painter's "fill" drawing (editorStore's drawing
// slice: the undo label, tracking and the "another tool cancels" rules come
// with it); the fill itself, a grid as big as the view, lives here.

import { toast } from "@/components/ui/toast-store";
import { burnPolyline, burnSegments, cellAt, createGrid } from "@/core/fill/grid";
import { fillRings, type FillRings } from "@/core/fill/polygon";
import { squareRing, type LineSource } from "@/core/fill/square";
import { FillSpread, type Dirty } from "@/core/fill/spread";
import { pageIdOf } from "@/core/calibration/calibration";
import { notifyMarkups, type LayerView, type PressBrush, type PressContext } from "@/features/viewer";

import { editorStore, pageMarkups, setDrawing } from "./editor-store";

type Point = { x: number; y: number };

/** NFR5: the spread from painted cells, per frame in CSS px, for the first second of a paint and after it. */
export const SPREAD_PX = { first: 8, after: 24 } as const;
/** D4: the brush's diameter in CSS px. */
export const BRUSH_PX = 18;
/** D5: the fill's colour (the measure colour) at 35 % opacity. */
const FILL_RGBA = [255, 0, 0, 89] as const;
/** The picked walls' flash: the fill's colour. */
const WALL_FLASH = "rgba(255, 0, 0, 0.85)";

export const FILL_LEAKED =
  "The fill leaked out of the room, so it was taken back. Block the opening with a Length line, or zoom out if the room is bigger than the view, then click inside the room again.";
/** A paint (Shift + drag) that let the fill out: it stays until undone or erased. */
export const FILL_PAINT_LEAKED = "The fill leaked out of the room. Ctrl+Z undoes the stroke, or erase the opening with Ctrl + drag.";
export const FILL_EMPTY = "Nothing is filled yet. Click inside a room.";
/** How far (cells) an outline edge may be from the wall it is put on. */
const SQUARE_CELLS = 1.5;
export const FILL_NO_LINES = "The drawing's lines are still being read. Try again in a moment.";
export const FILL_OUTSIDE = "This fill covers the view it started in. Press inside it, or Esc to start a fill in this view.";
export const FILL_WALLS_TIP = "Tip: Alt+click a wall line so the fill stops only at walls, not at ceiling grids, hatching or pipes.";
export const FILL_WALLS_ALL = "Fill stops at every line again.";
export const FILL_WALLS_MISS = "No line under the pointer. Alt+click right on a wall line.";
export const FILL_WALLS_NONE_HERE = "None of this page's lines are drawn like the walls you picked, so the fill stops at every line here. Alt+click a wall on this page.";
export const FILL_WALLS_REMOVED = "That kind of line no longer stops the fill.";
export const fillWallsPicked = (lines: number, kinds: number): string =>
  `Fill now stops only at ${kinds === 1 ? "lines drawn like this one" : `the ${kinds} kinds of line you picked`} (${lines.toLocaleString("en-NZ")} on this page). Alt+click another kind of line to add it, or empty paper to stop at every line again.`;

/** How near (CSS px) an Alt+click must be to a line to pick it. */
export const PICK_PX = 6;
/** How long (ms) the picked walls flash. */
const FLASH_MS = 1500;
/** Drawings whose walls are remembered (the oldest is forgotten). */
const MAX_REMEMBERED = 50;
const WALLS_STORAGE_KEY = "plan-markup.fill-walls";

type Session = {
  pageId: string;
  spread: FillSpread;
  /** CSS px per cell at the zoom the fill started at. */
  cellPx: number;
  image: ImageData | null;
  canvas: HTMLCanvasElement | OffscreenCanvas | null;
  /** The lines that stopped the fill (walls, measurements across openings): its outline goes onto them. */
  lines: LineSource[];
  /** `spent`: a click whose fill leaked; the rest of its drag fills nothing. */
  pressed: { brush: PressBrush; last: { x: number; y: number }; since: number; spent?: boolean } | null;
  frame: number | null;
  leakShown: boolean;
};

let session: Session | null = null;

/** Each drawing's wall styles (line style keys, core/snap/extract); a drawing without: every line stops the fill. */
let wallsByDocument: Map<string, string[]> | null = null;
/** The tip about walls is shown once a session. */
let tipShown = false;
/** The picked walls, flashed on the page for a moment. */
let flash: { pageId: string; coords: number[]; until: number } | null = null;

function rememberedWalls(): Map<string, string[]> {
  if (wallsByDocument) return wallsByDocument;
  wallsByDocument = new Map();
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(WALLS_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (Array.isArray(parsed)) {
      for (const entry of parsed) {
        if (Array.isArray(entry) && typeof entry[0] === "string" && Array.isArray(entry[1]) && entry[1].every((k: unknown) => typeof k === "string")) {
          wallsByDocument.set(entry[0], entry[1] as string[]);
        }
      }
    }
  } catch {
    // Unreadable or blocked storage: walls are kept for this session only.
  }
  return wallsByDocument;
}

/** The line styles that stop the fill on `documentId` (empty: every line). */
export function wallsOf(documentId: string): readonly string[] {
  return rememberedWalls().get(documentId) ?? [];
}

function setWalls(documentId: string, walls: readonly string[]): void {
  const all = rememberedWalls();
  all.delete(documentId);
  if (walls.length > 0) all.set(documentId, [...walls]);
  while (all.size > MAX_REMEMBERED) all.delete(all.keys().next().value as string);
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(WALLS_STORAGE_KEY, JSON.stringify([...all]));
  } catch {
    // Storage full or blocked: still used for this session.
  }
}

/** Tests: forgets every drawing's walls and the tip. */
export function resetFillWalls(): void {
  wallsByDocument = new Map();
  tipShown = false;
  flash = null;
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(WALLS_STORAGE_KEY);
  } catch {
    // Nothing to forget.
  }
}

type Linework = NonNullable<PressContext["segments"]>;

/** 1 for each of the page's styles that is a wall; null when every line stops the fill. */
export function wallMask(segments: Linework, walls: readonly string[]): Uint8Array | null {
  if (walls.length === 0 || !segments.styles || !segments.styleKeys) return null;
  const mask = new Uint8Array(segments.styleKeys.length);
  const wanted = new Set(walls);
  let any = false;
  segments.styleKeys.forEach((key, i) => {
    if (wanted.has(key)) {
      mask[i] = 1;
      any = true;
    }
  });
  return any ? mask : null;
}

/** The segment nearest `p` (user space) within `tolerance`, or -1. */
function nearestSegment(segments: Linework, p: Point, tolerance: number): number {
  const { coords, count } = segments;
  let best = -1;
  let bestD = tolerance * tolerance;
  for (let i = 0; i < count; i++) {
    const ax = coords[4 * i];
    const ay = coords[4 * i + 1];
    const bx = coords[4 * i + 2];
    const by = coords[4 * i + 3];
    // Box test first: most segments are nowhere near.
    if (Math.min(ax, bx) - tolerance > p.x || Math.max(ax, bx) + tolerance < p.x || Math.min(ay, by) - tolerance > p.y || Math.max(ay, by) + tolerance < p.y) continue;
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / len2)) : 0;
    const ex = ax + t * dx - p.x;
    const ey = ay + t * dy - p.y;
    const d = ex * ex + ey * ey;
    if (d <= bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/** Alt+click with Dynamic fill: the line's style becomes a wall (again: no longer one); empty paper: every line again. */
function pickWall(point: Point, at: PressContext): void {
  const segments = at.segments;
  if (!segments) {
    toast({ title: FILL_NO_LINES, variant: "info" });
    return;
  }
  // The walls change: a fill in progress started with the old ones.
  discardFill();
  const walls = wallsOf(at.documentId);
  const hit = segments.styles && segments.styleKeys ? nearestSegment(segments, point, PICK_PX * at.cell) : -1;
  if (hit < 0) {
    if (walls.length > 0) {
      setWalls(at.documentId, []);
      flash = null;
      toast({ title: FILL_WALLS_ALL, variant: "info" });
    } else {
      toast({ title: FILL_WALLS_MISS, variant: "info" });
    }
    notifyMarkups({ activeOnly: true });
    return;
  }
  const key = segments.styleKeys![segments.styles![hit]];
  const next = walls.includes(key) ? walls.filter((k) => k !== key) : [...walls, key];
  setWalls(at.documentId, next);
  const mask = wallMask(segments, next);
  if (!mask) {
    flash = null;
    toast({ title: next.length === 0 ? FILL_WALLS_ALL : FILL_WALLS_REMOVED, variant: "info" });
    notifyMarkups({ activeOnly: true });
    return;
  }
  // The walls in view flash for a moment, so it is clear which lines were picked.
  const { coords, count } = segments;
  const styles = segments.styles!;
  const w = at.window;
  const shown: number[] = [];
  let lines = 0;
  for (let i = 0; i < count; i++) {
    if (mask[styles[i]] !== 1) continue;
    lines++;
    const ax = coords[4 * i];
    const ay = coords[4 * i + 1];
    const bx = coords[4 * i + 2];
    const by = coords[4 * i + 3];
    if (shown.length < 4 * 200_000 && Math.max(ax, bx) >= w.x0 && Math.min(ax, bx) <= w.x1 && Math.max(ay, by) >= w.y0 && Math.min(ay, by) <= w.y1) shown.push(ax, ay, bx, by);
  }
  flash = { pageId: pageIdOf(at.documentId, at.pageIndex), coords: shown, until: fillFrames.now() + FLASH_MS };
  setTimeout(() => notifyMarkups({ activeOnly: true }), FLASH_MS + 20);
  const removed = walls.includes(key);
  toast({ title: removed ? FILL_WALLS_REMOVED : fillWallsPicked(lines, next.length), variant: "info" });
  notifyMarkups({ activeOnly: true });
}

/** Layer 3 with Dynamic fill: the walls just picked, for a moment. */
export function paintWallFlash(c: CanvasRenderingContext2D, view: LayerView): void {
  const f = flash;
  if (!f) return;
  if (fillFrames.now() > f.until) {
    flash = null;
    return;
  }
  if (f.pageId !== pageIdOf(view.documentId, view.pageIndex)) return;
  c.save();
  c.strokeStyle = WALL_FLASH;
  c.lineWidth = 2 * view.dpr;
  c.lineCap = "round";
  c.beginPath();
  for (let i = 0; i < f.coords.length; i += 4) {
    const a = view.toDevice({ x: f.coords[i], y: f.coords[i + 1] });
    const b = view.toDevice({ x: f.coords[i + 2], y: f.coords[i + 3] });
    c.moveTo(a.x, a.y);
    c.lineTo(b.x, b.y);
  }
  c.stroke();
  c.restore();
}

/** Frame scheduling (tests replace it). */
export const fillFrames = {
  request: (cb: () => void): number => (typeof requestAnimationFrame === "function" ? requestAnimationFrame(cb) : (setTimeout(cb, 16) as unknown as number)),
  cancel: (id: number): void => (typeof cancelAnimationFrame === "function" ? cancelAnimationFrame(id) : clearTimeout(id)),
  now: (): number => performance.now(),
};

/** The fill in progress on `pageId` (tests, the painter). */
export function fillOf(pageId: string): FillSpread | null {
  return session && session.pageId === pageId ? session.spread : null;
}

function overlayOf(w: number, h: number): Pick<Session, "canvas" | "image"> {
  try {
    const canvas = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h });
    const c = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    return c ? { canvas, image: c.createImageData(w, h) } : { canvas: null, image: null };
  } catch {
    return { canvas: null, image: null };
  }
}

/** Starts a fill on the page: the grid over the view, its walls and barriers. Null (with a toast) without linework. */
function start(at: PressContext): Session | null {
  if (!at.segments) {
    toast({ title: FILL_NO_LINES, variant: "info" });
    return null;
  }
  const pageId = pageIdOf(at.documentId, at.pageIndex);
  const grid = createGrid(at.window, at.cell);
  // Founder 2026-12-10: only the walls picked for this drawing stop the fill (none picked: every line).
  const walls = wallsOf(at.documentId);
  const mask = wallMask(at.segments, walls);
  if (walls.length > 0 && !mask) toast({ title: FILL_WALLS_NONE_HERE, variant: "info" });
  burnSegments(grid, at.segments.coords, at.segments.count, mask && at.segments.styles ? { styles: at.segments.styles, mask } : undefined);
  if (walls.length === 0 && !tipShown && at.segments.styleKeys && at.segments.styleKeys.length > 1) {
    tipShown = true;
    toast({ title: FILL_WALLS_TIP, variant: "info" });
  }
  // D3: Length and Polylength measurements are barriers.
  const barriers: number[] = [];
  for (const m of pageMarkups(editorStore.getState(), at.documentId, pageId)) {
    if (m.type !== "length" && m.type !== "polylength") continue;
    burnPolyline(grid, m.points);
    for (let i = 1; i < m.points.length; i++) barriers.push(m.points[i - 1].x, m.points[i - 1].y, m.points[i].x, m.points[i].y);
  }
  const styles = at.segments.styles;
  const s: Session = {
    pageId,
    spread: new FillSpread(grid),
    lines: [
      { coords: at.segments.coords, count: at.segments.count, ...(mask && styles ? { keep: (i: number) => mask[styles[i]] === 1 } : {}) },
      { coords: barriers, count: barriers.length / 4 },
    ],
    cellPx: grid.cell / at.cell,
    ...overlayOf(grid.w, grid.h),
    pressed: null,
    frame: null,
    leakShown: false,
  };
  setDrawing({ tool: "fill", pageId, pageIndex: at.pageIndex, points: [] });
  return s;
}

/** Copies the changed cells into the overlay image. */
function show(s: Session, dirty: Dirty | null): void {
  if (!dirty || !s.image || !s.canvas) return;
  const { w } = s.spread.grid;
  const data = s.image.data;
  const filled = s.spread.filled;
  for (let y = dirty.y0; y <= dirty.y1; y++) {
    for (let x = dirty.x0; x <= dirty.x1; x++) {
      const i = y * w + x;
      const o = i * 4;
      data[o] = FILL_RGBA[0];
      data[o + 1] = FILL_RGBA[1];
      data[o + 2] = FILL_RGBA[2];
      data[o + 3] = filled[i] ? FILL_RGBA[3] : 0;
    }
  }
  const c = s.canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  c?.putImageData(s.image, 0, 0, dirty.x0, dirty.y0, dirty.x1 - dirty.x0 + 1, dirty.y1 - dirty.y0 + 1);
}

function showAll(s: Session): void {
  const { w, h } = s.spread.grid;
  show(s, { x0: 0, y0: 0, x1: w - 1, y1: h - 1 });
}

function checkLeak(s: Session): void {
  if (s.spread.leaked && !s.leakShown) {
    s.leakShown = true;
    toast({ title: FILL_PAINT_LEAKED, variant: "warning" });
  }
  if (!s.spread.leaked) s.leakShown = false;
}

/**
 * Founder 2026-12-11: a click's spread, all at once. A fill that leaked is taken back (the next
 * click in a closed room fills again) and says how to close the room.
 */
function spreadClick(s: Session): void {
  show(s, s.spread.spreadAll());
  if (!s.spread.leaked) return;
  s.spread.undoStroke();
  showAll(s);
  if (s.pressed) s.pressed.spent = true;
  toast({ title: FILL_LEAKED, variant: "warning" });
}

/** One frame of a paint: the spread from the painted cells grows by a band (faster after the first second). */
function tick(): void {
  const s = session;
  if (!s) return;
  s.frame = null;
  if (!s.pressed || s.pressed.brush !== "paint") return;
  const px = fillFrames.now() - s.pressed.since < 1000 ? SPREAD_PX.first : SPREAD_PX.after;
  show(s, s.spread.step((10 * px) / s.cellPx));
  checkLeak(s);
  notifyMarkups({ activeOnly: true });
  // Frames run while there is something to spread (a drag seeding more starts them again).
  if (s.spread.growing) s.frame = fillFrames.request(tick);
}

function brushAt(s: Session, brush: PressBrush, x: number, y: number): void {
  const r = BRUSH_PX / 2 / s.cellPx;
  show(s, brush === "erase" ? s.spread.erase(x, y, r) : s.spread.paint(x, y, r));
}

/** The viewer's press, drag and release with Dynamic fill (user space). */
export function fillPress(phase: "start" | "move" | "end", point: Point, at: PressContext, brush: PressBrush): void {
  if (brush === "pick") {
    if (phase === "start") pickWall(point, at);
    return;
  }
  if (phase === "start") {
    const pageId = pageIdOf(at.documentId, at.pageIndex);
    // Review R1: a press outside the grid (the view moved since the fill started) starts an
    // empty fill again in this view; a fill with cells stays and says why.
    const outside = session !== null && cellAt(session.spread.grid, point) === null;
    if (outside && session!.spread.count > 0 && session!.pageId === pageId) {
      toast({ title: FILL_OUTSIDE, variant: "info" });
      return;
    }
    if (!session || session.pageId !== pageId || outside) {
      discardFill();
      session = start(at);
    }
  }
  const s = session;
  if (!s) return;
  const c = cellAt(s.spread.grid, point);
  if (phase === "start") {
    if (!c) return; // outside the view the fill started in
    s.spread.beginStroke(brush);
    s.pressed = { brush, last: c, since: fillFrames.now() };
    if (brush === "grow") {
      s.spread.seed(c.x, c.y);
      spreadClick(s);
    } else {
      brushAt(s, brush, c.x, c.y);
      checkLeak(s);
      if (brush === "paint" && s.frame === null) s.frame = fillFrames.request(tick);
    }
  } else if (phase === "move" && s.pressed && c) {
    const { last } = s.pressed;
    if (s.pressed.brush === "grow") {
      // A drag fills every room it crosses.
      if (!s.pressed.spent) {
        s.spread.seedLine(last.x, last.y, c.x, c.y);
        spreadClick(s);
      }
    } else {
      // The brush along the drag, a step per brush radius.
      const n = Math.max(1, Math.ceil(Math.hypot(c.x - last.x, c.y - last.y) / Math.max(1, BRUSH_PX / 4 / s.cellPx)));
      for (let t = 1; t <= n; t++) brushAt(s, s.pressed.brush, Math.round(last.x + ((c.x - last.x) * t) / n), Math.round(last.y + ((c.y - last.y) * t) / n));
      checkLeak(s);
    }
    s.pressed.last = c;
    if (s.frame === null && s.pressed.brush === "paint" && s.spread.growing) s.frame = fillFrames.request(tick);
  } else if (phase === "end") {
    s.pressed = null;
    s.spread.endStroke();
    if (s.frame !== null) fillFrames.cancel(s.frame);
    s.frame = null;
  }
  notifyMarkups({ activeOnly: true });
}

/** Ctrl+Z / Backspace while filling: undoes the last stroke; false when there is none. */
export function undoFillStroke(): boolean {
  const s = session;
  if (!s || !s.spread.undoStroke()) return false;
  showAll(s);
  checkLeak(s);
  notifyMarkups({ activeOnly: true });
  return true;
}

/** Ends the fill without an area (Esc, another tool, page or tab). */
export function discardFill(): void {
  const s = session;
  if (!s) return;
  if (s.frame !== null) fillFrames.cancel(s.frame);
  session = null;
  if (editorStore.getState().tools.drawing?.tool === "fill") setDrawing(null);
  notifyMarkups({ drawingEnded: true });
}

/**
 * Enter: the fill as an area's rings (user space) and ends it; null (with a toast) when
 * nothing is filled or it leaked. The caller adds the markup.
 */
export function takeFillRings(): (FillRings & { pageId: string }) | null {
  const s = session;
  if (!s) return null;
  if (s.spread.leaked) {
    toast({ title: FILL_PAINT_LEAKED, variant: "warning" });
    return null;
  }
  s.spread.endStroke();
  const rings = s.spread.count > 0 ? fillRings(s.spread.grid, s.spread.filled, s.spread.erased) : null;
  if (!rings || rings.outer.length < 3) {
    toast({ title: FILL_EMPTY, variant: "info" });
    return null;
  }
  if (rings.stray > 0) {
    toast({
      title: `${rings.stray} unconnected ${rings.stray === 1 ? "patch was" : "patches were"} left out. Fill it separately, or paint a bridge with Shift + drag.`,
      variant: "info",
    });
  }
  const pageId = s.pageId;
  const lines = s.lines;
  const tol = SQUARE_CELLS * s.spread.grid.cell;
  discardFill();
  // Founder 2026-12-11: rooms are rectangles, rhombuses, triangles: the outline onto their walls.
  return { ...rings, outer: squareRing(rings.outer, lines, tol), pageId };
}

/** The filled area so far in user units² (null without a fill on the page). */
export function fillAreaUser(pageId: string): number | null {
  const s = session && session.pageId === pageId ? session : null;
  return s ? s.spread.count * s.spread.grid.cell * s.spread.grid.cell : null;
}

/** Layer 3: the fill over the page (each cell where the grid maps it). */
export function paintFill(c: CanvasRenderingContext2D, view: LayerView): void {
  const s = session;
  if (!s || !s.canvas || s.pageId !== pageIdOf(view.documentId, view.pageIndex)) return;
  const g = s.spread.grid;
  const o = view.toDevice({ x: g.x0, y: g.y0 });
  const ex = view.toDevice({ x: g.x0 + g.cell, y: g.y0 });
  const ey = view.toDevice({ x: g.x0, y: g.y0 + g.cell });
  c.save();
  c.imageSmoothingEnabled = false;
  c.setTransform(ex.x - o.x, ex.y - o.y, ey.x - o.x, ey.y - o.y, o.x, o.y);
  c.drawImage(s.canvas as CanvasImageSource, 0, 0);
  c.restore();
}
