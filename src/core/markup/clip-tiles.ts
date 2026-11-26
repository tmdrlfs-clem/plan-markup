// Select Area, on screen (founder 2026-11-26): a pasted part keeps its picture
// for the screen, drawn at up to 3072 px. Zoomed in further than that picture
// holds, the part in view is drawn again from its own PDF, in tiles at the
// zoom's power-of-two scale (as the sheet's own tiles are), so it stays as sharp
// as the sheet around it. Which tiles: only those over the canvas. Framework-free.

import { bucketForScale, bucketScale, MAX_BUCKET, MIN_BUCKET, tileGrid, type TileGrid } from "@/core/render/tiles";

type Point = { x: number; y: number };

/** Tiles of a clip's detail, device px each side. */
export const CLIP_TILE_SIZE = 512;
/** At most this many tiles drawn for one pasted part at a time (a lower scale is used past it). */
export const MAX_CLIP_TILES = 48;
/** The picture is enough while it is drawn at most this much larger than its pixels. */
export const PREVIEW_ENOUGH = 1.25;

export type ClipTilePlan = { bucket: number; scale: number; grid: TileGrid; tiles: { col: number; row: number }[] };

/**
 * The detail tiles of a clip page shown `shown` pt (its /Rotate applied) whose
 * picture is `previewWidth` px wide, drawn onto device corners p0 (top left),
 * p1 (top right) and p3 (bottom left) on a `canvas` of device px; null when the
 * picture is enough (or the box is degenerate).
 */
export function clipTilePlan(
  shown: { width: number; height: number },
  previewWidth: number,
  corners: readonly [Point, Point, Point, Point],
  canvas: { width: number; height: number },
): ClipTilePlan | null {
  const [p0, p1, , p3] = corners;
  const a = { x: p1.x - p0.x, y: p1.y - p0.y };
  const b = { x: p3.x - p0.x, y: p3.y - p0.y };
  const det = a.x * b.y - a.y * b.x;
  if (!(shown.width > 0 && shown.height > 0 && previewWidth > 0) || Math.abs(det) < 1e-9) return null;
  const k = Math.max(Math.hypot(a.x, a.y) / shown.width, Math.hypot(b.x, b.y) / shown.height);
  if (k <= (previewWidth / shown.width) * PREVIEW_ENOUGH) return null;
  // The canvas's corners in the box's own (u, v), 0…1 across it.
  const uv = (p: Point) => {
    const dx = p.x - p0.x;
    const dy = p.y - p0.y;
    return { u: (dx * b.y - dy * b.x) / det, v: (a.x * dy - a.y * dx) / det };
  };
  const cs = [uv({ x: 0, y: 0 }), uv({ x: canvas.width, y: 0 }), uv({ x: 0, y: canvas.height }), uv({ x: canvas.width, y: canvas.height })];
  const u0 = Math.max(0, Math.min(...cs.map((c) => c.u)));
  const u1 = Math.min(1, Math.max(...cs.map((c) => c.u)));
  const v0 = Math.max(0, Math.min(...cs.map((c) => c.v)));
  const v1 = Math.min(1, Math.max(...cs.map((c) => c.v)));
  if (!(u1 > u0 && v1 > v0)) return null;
  for (let bucket = Math.min(MAX_BUCKET, Math.max(MIN_BUCKET, bucketForScale(k))); bucket >= MIN_BUCKET; bucket--) {
    const scale = bucketScale(bucket);
    const grid = tileGrid(shown, scale, CLIP_TILE_SIZE);
    const w = shown.width * scale;
    const h = shown.height * scale;
    const c0 = Math.max(0, Math.floor((u0 * w) / CLIP_TILE_SIZE));
    const c1 = Math.min(grid.cols - 1, Math.floor((u1 * w - 1e-6) / CLIP_TILE_SIZE));
    const r0 = Math.max(0, Math.floor((v0 * h) / CLIP_TILE_SIZE));
    const r1 = Math.min(grid.rows - 1, Math.floor((v1 * h - 1e-6) / CLIP_TILE_SIZE));
    if ((c1 - c0 + 1) * (r1 - r0 + 1) > MAX_CLIP_TILES) continue;
    if (scale * shown.width <= previewWidth * PREVIEW_ENOUGH) return null;
    const tiles: { col: number; row: number }[] = [];
    for (let row = r0; row <= r1; row++) for (let col = c0; col <= c1; col++) tiles.push({ col, row });
    return { bucket, scale, grid, tiles };
  }
  return null;
}

/** The transform (canvas a b c d e f) that draws a tile's grid px of `plan` onto the corners. */
export function clipTileTransform(plan: ClipTilePlan, shown: { width: number; height: number }, corners: readonly [Point, Point, Point, Point]): [number, number, number, number, number, number] {
  const [p0, p1, , p3] = corners;
  const w = shown.width * plan.scale;
  const h = shown.height * plan.scale;
  return [(p1.x - p0.x) / w, (p1.y - p0.y) / w, (p3.x - p0.x) / h, (p3.y - p0.y) / h, p0.x, p0.y];
}
