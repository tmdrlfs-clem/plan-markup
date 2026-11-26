import { describe, expect, it } from "vitest";

import { clipTilePlan, clipTileTransform, CLIP_TILE_SIZE, MAX_CLIP_TILES } from "./clip-tiles";

const shown = { width: 400, height: 200 };
/** The part drawn upright, `k` device px a point, its top left at (x, y). */
const box = (k: number, x = 0, y = 0) =>
  [
    { x, y },
    { x: x + 400 * k, y },
    { x: x + 400 * k, y: y + 200 * k },
    { x, y: y + 200 * k },
  ] as const;
const canvas = { width: 1000, height: 800 };

describe("clipTilePlan", () => {
  it("leaves the picture while it is sharp enough", () => {
    // Picture 3072 px over 400 pt: 7.68 px a point.
    expect(clipTilePlan(shown, 3072, box(2), canvas)).toBeNull();
    expect(clipTilePlan(shown, 3072, box(9), canvas)).toBeNull();
  });

  it("asks for the tiles in view at the zoom's power-of-two scale", () => {
    const plan = clipTilePlan(shown, 3072, box(20), canvas)!;
    expect(plan.bucket).toBe(5);
    expect(plan.scale).toBe(32);
    // 1000 x 800 device px of a part 8000 x 4000 at 20, i.e. 1/8 x 1/5 of it, at 32: 1600 x 1280 px.
    expect(plan.tiles).toEqual([
      { col: 0, row: 0 },
      { col: 1, row: 0 },
      { col: 2, row: 0 },
      { col: 3, row: 0 },
      { col: 0, row: 1 },
      { col: 1, row: 1 },
      { col: 2, row: 1 },
      { col: 3, row: 1 },
      { col: 0, row: 2 },
      { col: 1, row: 2 },
      { col: 2, row: 2 },
      { col: 3, row: 2 },
    ]);
  });

  it("asks only for the part in view when the part is scrolled", () => {
    const plan = clipTilePlan(shown, 3072, box(20, -4000, -2000), canvas)!;
    const cols = new Set(plan.tiles.map((t) => t.col));
    const rows = new Set(plan.tiles.map((t) => t.row));
    // u 0.5…0.625, v 0.5…0.7 of 12800 x 6400 px.
    expect([...cols]).toEqual([12, 13, 14, 15]);
    expect([...rows]).toEqual([6, 7, 8]);
  });

  it("draws nothing for a part wholly out of view", () => {
    expect(clipTilePlan(shown, 3072, box(20, 5000, 0), canvas)).toBeNull();
  });

  it("steps down a scale rather than asking for too many tiles", () => {
    const plan = clipTilePlan(shown, 1024, box(20), { width: 8000, height: 4000 })!;
    expect(plan.tiles.length).toBeLessThanOrEqual(MAX_CLIP_TILES);
    expect(plan.scale).toBeLessThan(32);
  });

  it("follows a turned part", () => {
    // Turned a quarter: top left at (800, 0), its top edge running down.
    const turned = [
      { x: 800, y: 0 },
      { x: 800, y: 8000 },
      { x: -3200, y: 8000 },
      { x: -3200, y: 0 },
    ] as const;
    const plan = clipTilePlan(shown, 3072, turned, canvas)!;
    expect(plan.scale).toBe(32);
    // In view: the top edge's first 800 px (u 0…0.1) and v 0…0.2 of the part.
    expect(Math.max(...plan.tiles.map((t) => t.col))).toBe(Math.floor((0.1 * 12800) / CLIP_TILE_SIZE));
    expect(Math.max(...plan.tiles.map((t) => t.row))).toBe(Math.floor((0.2 * 6400) / CLIP_TILE_SIZE));
  });
});

describe("clipTileTransform", () => {
  it("maps the grid's px onto the corners", () => {
    const plan = clipTilePlan(shown, 3072, box(20, 10, 20), canvas)!;
    const [a, b, c, d, e, f] = clipTileTransform(plan, shown, box(20, 10, 20));
    const at = (x: number, y: number) => ({ x: a * x + c * y + e, y: b * x + d * y + f });
    expect(at(0, 0)).toEqual({ x: 10, y: 20 });
    expect(at(400 * 32, 200 * 32)).toEqual({ x: 10 + 8000, y: 20 + 4000 });
  });
});
