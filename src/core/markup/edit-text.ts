// Edit text (founder 2026-11-30): PDF text is "edited" by covering it and
// writing the new text over it, as Revu users do by hand with White-out and
// Typewriter. Framework-free geometry: from the selected glyph boxes (or a box
// drawn over text that is lines or a picture) to the covers, the typewriter's
// box and its font size, and the selected text with its line breaks.

import type { PageTextIndex } from "@/core/search/page-text";
import type { TextItem } from "@/core/search/page-text";
import type { TextMatch } from "@/core/search/match";

import { TEXT_LINE_HEIGHT } from "./text";

type Point = { x: number; y: number };

/** A cover reaches this share of its line's height past the glyph box on every side (antialiasing, descenders). */
export const COVER_PAD = 0.12;
/** A box drawn by hand is roomier than its text: the text is this share of the box's height. */
export const DRAWN_BOX_TEXT = 0.8;
/** A typewriter's text size stays in the schema's range (points). */
export const MIN_FONT_PT = 1;
export const MAX_FONT_PT = 144;

const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const len = (v: Point) => Math.hypot(v.x, v.y);
const unit = (v: Point): Point => {
  const d = len(v) || 1;
  return { x: v.x / d, y: v.y / d };
};
const at = (o: Point, r: Point, u: Point, s: number, t: number): Point => ({ x: o.x + r.x * s + u.x * t, y: o.y + r.y * s + u.y * t });

/** Glyph boxes, four points each: bottom left, bottom right, top right, top left. */
function quads(points: readonly Point[]): Point[][] {
  const out: Point[][] = [];
  for (let i = 0; i + 3 < points.length; i += 4) out.push(points.slice(i, i + 4));
  return out;
}

/** Each glyph box grown by COVER_PAD of its height (four points each, as given). */
export function coverQuads(points: readonly Point[]): Point[][] {
  return quads(points).map(([bl, br, , tl]) => {
    const right = unit(sub(br, bl));
    const up = unit(sub(tl, bl));
    const w = len(sub(br, bl));
    const h = len(sub(tl, bl));
    const pad = h * COVER_PAD;
    return [at(bl, right, up, -pad, -pad), at(bl, right, up, w + pad, -pad), at(bl, right, up, w + pad, h + pad), at(bl, right, up, -pad, h + pad)];
  });
}

/**
 * The typewriter for the selected glyph boxes: its four corners (top left,
 * top right, bottom right, bottom left, as text-tool's boxes; it is sized to
 * the text once typed) along the first box's baseline, from the top left of
 * all of them, and its font size (user space units) so one line is one glyph
 * box high. Null without a box.
 */
export function typewriterBox(points: readonly Point[]): { points: [Point, Point, Point, Point]; font: number } | null {
  const all = quads(points);
  if (all.length === 0) return null;
  const [bl, br, , tl] = all[0];
  const right = unit(sub(br, bl));
  const up = unit(sub(tl, bl));
  const h = len(sub(tl, bl));
  if (h <= 0) return null;
  // The text's extent in the first box's frame (s along the baseline, t up).
  let minS = Infinity;
  let maxS = -Infinity;
  let maxT = -Infinity;
  let minT = Infinity;
  for (const q of all) {
    for (const p of q) {
      const d = sub(p, bl);
      const s = d.x * right.x + d.y * right.y;
      const t = d.x * up.x + d.y * up.y;
      minS = Math.min(minS, s);
      maxS = Math.max(maxS, s);
      minT = Math.min(minT, t);
      maxT = Math.max(maxT, t);
    }
  }
  const font = h / TEXT_LINE_HEIGHT;
  return {
    points: [at(bl, right, up, minS, maxT), at(bl, right, up, maxS, maxT), at(bl, right, up, maxS, minT), at(bl, right, up, minS, minT)],
    font,
  };
}

/** A box drawn over text that is lines or a picture (four corners from the screen's top left): its cover (glyph-box order) and the typewriter's font size. */
export function drawnBox(box: readonly [Point, Point, Point, Point]): { cover: Point[]; font: number } {
  const [tl, tr, br, bl] = box;
  const h = len(sub(bl, tl));
  return { cover: [bl, br, tr, tl], font: (h * DRAWN_BOX_TEXT) / TEXT_LINE_HEIGHT };
}

/** A font size in user space as the style's points, in the schema's range. */
export function fontPoints(font: number, userUnit: number): number {
  const pt = font * (userUnit > 0 ? userUnit : 1);
  return Math.min(MAX_FONT_PT, Math.max(MIN_FONT_PT, Math.round(pt * 10) / 10));
}

/** The selected text with a line break where the PDF ends a line (the index joins lines with a space). */
export function selectedLines(items: readonly TextItem[], index: PageTextIndex, selection: TextMatch): string {
  let out = "";
  let lastItem = -1;
  for (let i = selection.start; i < selection.end; i++) {
    const item = index.charItem[i];
    if (item === -1) {
      out += lastItem >= 0 && items[lastItem]?.eol ? "\n" : index.text[i];
      continue;
    }
    lastItem = item;
    out += index.text[i];
  }
  return out;
}
