// Founder 2026-12-09 (Revu's Properties > Layout): where the selected markups
// sit on the sheet as it is shown — X and Y of their box's top left from the
// sheet's top left, and its width and height, in millimetres of paper — and
// the markups moved or resized to a box typed in. Framework-free.
//
// Markup points are in PDF user space (bottom-left origin, the page's own box,
// before /Rotate and /UserUnit); the sheet as shown has its origin at the top
// left after /Rotate, so the box is measured there.

import type { Markup } from "@/core/schema/markup";

import { markupBounds, type Point } from "./geometry";
import { transformMarkup } from "./transform";

/** The page as the viewer knows it: its box in user space, its /Rotate and its /UserUnit. */
export type LayoutPage = { view?: readonly [number, number, number, number]; width: number; height: number; rotate: number; userUnit?: number };

/** A box on the sheet as shown, in user-space units from its top left. */
export type LayoutBox = { x: number; y: number; width: number; height: number };

/** Millimetres per PDF point. */
const MM_PER_PT = 25.4 / 72;

/** The page's mapping from user space to the sheet as shown (top-left origin, y down) and back. */
export function sheetFrame(page: LayoutPage): { toSheet: (p: Point) => Point; fromSheet: (q: Point) => Point; mmPerUnit: number } {
  const u = page.userUnit && page.userUnit > 0 ? page.userUnit : 1;
  const rotate = (((page.rotate % 360) + 360) % 360) as 0 | 90 | 180 | 270;
  // Hand-made pages (tests) have no box: the unrotated size from the origin.
  const unrotated = rotate === 90 || rotate === 270 ? [page.height / u, page.width / u] : [page.width / u, page.height / u];
  const [x0, y0, x1, y1] = page.view ?? [0, 0, unrotated[0], unrotated[1]];
  const w = x1 - x0;
  const h = y1 - y0;
  const toSheet = (p: Point): Point => {
    const x = p.x - x0;
    const y = p.y - y0;
    switch (rotate) {
      case 90:
        return { x: y, y: x };
      case 180:
        return { x: w - x, y };
      case 270:
        return { x: h - y, y: w - x };
      default:
        return { x, y: h - y };
    }
  };
  const fromSheet = (q: Point): Point => {
    switch (rotate) {
      case 90:
        return { x: x0 + q.y, y: y0 + q.x };
      case 180:
        return { x: x0 + w - q.x, y: y0 + q.y };
      case 270:
        return { x: x0 + w - q.y, y: y0 + h - q.x };
      default:
        return { x: x0 + q.x, y: y0 + h - q.y };
    }
  };
  return { toSheet, fromSheet, mmPerUnit: u * MM_PER_PT };
}

/** The box around `markups` on the sheet as shown (user units); null for none. */
export function layoutOf(markups: readonly Markup[], page: LayoutPage): LayoutBox | null {
  if (markups.length === 0) return null;
  const { toSheet } = sheetFrame(page);
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const m of markups) {
    const b = markupBounds(m);
    for (const p of [
      { x: b.x, y: b.y },
      { x: b.x + b.width, y: b.y },
      { x: b.x, y: b.y + b.height },
      { x: b.x + b.width, y: b.y + b.height },
    ]) {
      const q = toSheet(p);
      x0 = Math.min(x0, q.x);
      y0 = Math.min(y0, q.y);
      x1 = Math.max(x1, q.x);
      y1 = Math.max(y1, q.y);
    }
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Types drawn at a fixed size around one point (a note, an insert caret, a paperclip): they move but do not resize. */
const FIXED_SIZE = new Set<Markup["type"]>(["note", "caret", "attachment"]);

/** Which sides of the box can be typed: a fixed-size icon or a box with no extent that way cannot be stretched. */
export function resizable(markups: readonly Markup[], box: LayoutBox): { width: boolean; height: boolean } {
  const fixed = markups.every((m) => FIXED_SIZE.has(m.type) || (m.type === "count" && m.points.length === 1));
  return { width: !fixed && box.width > 1e-6, height: !fixed && box.height > 1e-6 };
}

/** `m` moved and scaled so that the selection's box `from` becomes `to` (both on the sheet as shown). */
export function withLayout<M extends Markup>(m: M, page: LayoutPage, from: LayoutBox, to: LayoutBox): M {
  const { toSheet, fromSheet } = sheetFrame(page);
  const sx = from.width > 1e-6 ? to.width / from.width : 1;
  const sy = from.height > 1e-6 ? to.height / from.height : 1;
  if (sx === 1 && sy === 1 && to.x === from.x && to.y === from.y) return m;
  const f = (p: Point): Point => {
    const q = toSheet(p);
    return fromSheet({ x: to.x + (q.x - from.x) * sx, y: to.y + (q.y - from.y) * sy });
  };
  return transformMarkup(m, f);
}

/** A length in user units as millimetres on paper, and back. */
export function toMm(units: number, page: LayoutPage): number {
  return units * sheetFrame(page).mmPerUnit;
}
export function fromMm(mm: number, page: LayoutPage): number {
  return mm / sheetFrame(page).mmPerUnit;
}
