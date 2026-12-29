/**
 * How a sprinkler head's symbol is made up, for the screen, the PDF and the panel's pictures alike.
 * On its own, with nothing to import but a type: the export runs outside the app too (scripts/).
 */
import type { Point } from "../markup/geometry";

/** The symbol's proportions, as shares of its radius: the ring's thickness and the dot's radius. */
export const HEAD_SYMBOL = { ring: 0.13, dot: 0.53 } as const;
/** Founder 2026-12-30 (their sample): a head on exposed pipe is a ring with a cross in it; `cross`: how thick its arms are. */
export const EXPOSED_HEAD_SYMBOL = { ring: 0.11, cross: 0.27 } as const;
export type HeadSymbol = { ring: number; dot: number } | { ring: number; cross: number };

/** The cross's outline, as shares of the radius: twelve corners, its arms at 45° and ending under the ring. */
export function crossOutline(thick: number): Point[] {
  const w = thick / 2;
  const r = Math.sqrt(1 - w * w);
  const turn = (x: number, y: number): Point => ({ x: (x - y) * Math.SQRT1_2, y: (x + y) * Math.SQRT1_2 });
  return [turn(r, -w), turn(r, w), turn(w, w), turn(w, r), turn(-w, r), turn(-w, w), turn(-r, w), turn(-r, -w), turn(-w, -w), turn(-w, -r), turn(w, -r), turn(w, -w)];
}
