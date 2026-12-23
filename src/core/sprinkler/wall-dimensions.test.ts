import { describe, expect, it } from "vitest";

import { factorForRatio } from "@/core/calibration/calibration";
import { applyMarkupsOp, invertOp, opParts, type DocOp } from "@/core/commands/ops";
import { translateMarkup } from "@/core/markup/geometry";
import { markupSchema, type Markup } from "@/core/schema/markup";

import { manualHead, toMm, type HeadMarkup } from "./heads";
import { PIPE_STYLE, withPipeEffects, type PipeMarkup } from "./pipes";
import { NZS4541_V1 } from "./rules/rules";
import { attachedWalls, isWallDimension, proposeWalls, wallDimension, wallsChecked, withWallEffects, withWallEnd, type WallDimension } from "./wall-dimensions";
import { wallLines } from "./walls";

const k = factorForRatio(100);
const s = { x: k, y: k };
const SHA = "a".repeat(64);
const PAGE = `${SHA}:0`;
const NOW = "2026-12-23T00:00:00.000Z";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let n = 0;
const head = (x: number, y: number): HeadMarkup => manualHead({ x, y }, PAGE, null, "OH1", s, id(++n), NOW);
const wall = (ax: number, ay: number, bx: number, by: number): WallDimension => wallDimension({ x: ax, y: ay }, { x: bx, y: by }, PAGE, s, NOW, id(++n));
const rule = () => NZS4541_V1.hazards.OH1;
const scaleOf = () => s;
/** A room in mm with double walls: x 0 to 10 m, y 0 to 5 m. */
const faces = [0, 100].flatMap((o) => [
  [-o, -500, -o, 5500],
  [10000 + o, -500, 10000 + o, 5500],
  [-500, -o, 10500, -o],
  [-500, 5000 + o, 10500, 5000 + o],
]);
const work = { coords: faces.flat().map((v) => v / k), count: faces.length };
const ask = (targets: HeadMarkup[], heads = targets, walls: WallDimension[] = [], pipes: PipeMarkup[] = []) =>
  proposeWalls({ targets, heads, pipes, walls, ruleOf: rule, scale: s, lines: wallLines(work, targets.map((h) => ({ x: (h.points[0].x + h.points[2].x) / 2, y: (h.points[0].y + h.points[2].y) / 2 })), 6000, s) });
const ends = (found: ReturnType<typeof ask>) => found.map(({ a, b }) => [Math.round(b.x - a.x) + 0, Math.round(b.y - a.y) + 0]);
const mm = (m: Markup) => m.points.slice(0, 2).map((p) => [Math.round(toMm(p, s).x), Math.round(toMm(p, s).y)]);
const apply = (markups: readonly Markup[], op: DocOp) => opParts(op).reduce<readonly Markup[]>((all, o) => applyMarkupsOp(all, o), markups);

describe("proposeWalls", () => {
  it("a head's nearer wall across and along, and the farther one only when it is over the maximum", () => {
    expect(ends(ask([head(1500, 2000)]))).toEqual([
      [-1500, 0],
      [0, -2000],
      [0, 3000],
    ]);
  });

  it("not where another head comes before the wall; a row's same distance once", () => {
    const row = [head(1500, 1900), head(5000, 1900), head(8500, 1900)];
    expect(ends(ask(row))).toEqual([
      [-1500, 0],
      [0, -1900],
      [0, 3100],
      [1500, 0],
    ]);
    // The middle head alone: its row has the ends.
    expect(ends(ask([row[1]], row))).toEqual([
      [0, -1900],
      [0, 3100],
    ]);
  });

  it("a staggered row in front is in the way too", () => {
    const back = head(3500, 1500);
    const front = [head(1700, 3500), head(5300, 3500)];
    expect(ends(ask([back], [back, ...front]))).toEqual([[0, -1500]]);
  });

  it("asked again it adds only what is not there", () => {
    const h = head(1500, 1900);
    expect(ends(ask([h], [h], [wall(1500, 1900, 300, 1900)]))).toEqual([
      [0, -1900],
      [0, 3100],
    ]);
  });

  it("makes a valid markup", () => {
    expect(markupSchema.parse(wall(1500, 1900, 0, 1900))).toMatchObject({ type: "dimension", wall: true });
  });
});

describe("every head is set out from the walls (founder 2026-12-23)", () => {
  const all = (targets: HeadMarkup[], links: { a: { x: number; y: number }; b: { x: number; y: number } }[] = [], walls: WallDimension[] = []) =>
    proposeWalls({ targets, heads: targets, pipes: [], walls, links, ruleOf: rule, scale: s, lines: wallLines(work, targets.map((h) => ({ x: (h.points[0].x + h.points[2].x) / 2, y: (h.points[0].y + h.points[2].y) / 2 })), 16_000, s) });

  it("a head no figure ties to a wall gets its own, over the heads in between", () => {
    const heads = [head(1500, 1500), head(4000, 2100), head(6500, 1500)];
    // The middle one is out of line and has heads either side: nothing else gives its place across.
    const found = all(heads);
    const middle = found.filter((f) => f.head === heads[1]);
    expect(ends(middle)).toContainEqual([-4000, 0]);
    // Each head has one across and one up or down, or is in line with one that has.
    for (const h of [heads[0], heads[2]]) expect(ends(found.filter((f) => f.head === h)).some(([x]) => x !== 0)).toBe(true);
  });

  it("a head tied by a figure to one that has its wall needs none", () => {
    const heads = [head(1500, 1500), head(4000, 1500), head(6500, 1500)];
    const links = [{ a: { x: 1500, y: 1500 }, b: { x: 4000, y: 1500 } }, { a: { x: 4000, y: 1500 }, b: { x: 6500, y: 1500 } }];
    expect(all(heads, links).some((f) => f.head === heads[1])).toBe(false);
    // Without them the middle one is measured; asked again with it there, nothing is added.
    const alone = all(heads);
    expect(ends(alone.filter((f) => f.head === heads[1]))).toEqual([[-4000, 0]]);
    expect(all(heads, [], alone.map((f) => wall(f.a.x, f.a.y, f.b.x, f.b.y)))).toEqual([]);
  });

  it("one that only sets a head out, past another, is not red", () => {
    const heads = [head(1500, 1500), head(4000, 1500)];
    const far = wall(4000, 1500, 0, 1500);
    const color = (hs: HeadMarkup[]) => (wallsChecked([far], hs, rule, scaleOf)[0] as WallDimension).style.color;
    expect(color(heads)).toBe(far.style.color);
    expect(color([heads[1]])).toBe("#c8243a");
  });
});

describe("a wall distance follows its head", () => {
  const h = head(1500, 1900);
  const left = wall(1500, 1900, 0, 1900);
  const up = wall(1500, 1900, 1500, 0);
  const other = wall(4000, 1900, 4000, 0);
  const all: Markup[] = [left, h, up, other];
  const move = (dx: number, dy: number): DocOp => ({ kind: "markups.update", documentId: SHA, before: [h], after: [translateMarkup(h, { x: dx / k, y: dy / k })] });

  it("the wall stays where it is; undo puts all back", () => {
    const op = withWallEffects(move(300, -400), all, scaleOf);
    const after = apply(all, op);
    expect(mm(after[0])).toEqual([[1800, 1500], [0, 1500]]);
    expect(mm(after[2])).toEqual([[1800, 1500], [1800, 0]]);
    expect(after[3]).toBe(other);
    expect(apply(after, invertOp(op))).toEqual(all);
  });

  it("goes when its head is deleted or moved past the wall; undo puts it back in its place", () => {
    const gone = withWallEffects({ kind: "markups.remove", documentId: SHA, markups: [h], at: [1] }, all, scaleOf);
    expect(gone.kind).toBe("markups.remove");
    expect(apply(all, gone)).toEqual([other]);
    expect(apply(apply(all, gone), invertOp(gone))).toEqual(all);
    const past = withWallEffects(move(-1600, 0), all, scaleOf);
    const after = apply(all, past);
    expect(after.filter(isWallDimension).map((w) => w.id)).toEqual([up.id, other.id]);
    expect(apply(after, invertOp(past))).toEqual(all);
  });

  it("with a pipe that is moved, shortened or pulled out", () => {
    const pipe: PipeMarkup = { id: id(++n), pageId: PAGE, createdAt: NOW, type: "line", style: PIPE_STYLE, points: [{ x: 1500 / k, y: 1900 / k }, { x: 5500 / k, y: 1900 / k }], pipe: { spacing: 4000 } };
    const end = head(5500, 1900);
    const right = wall(5500, 1900, 10000, 1900);
    const list: Markup[] = [pipe, h, left, end, right];
    const shorter = { ...pipe, points: [pipe.points[0], { x: 3000 / k, y: 1900 / k }] } as PipeMarkup;
    const op = withWallEffects(withPipeEffects({ kind: "markups.update", documentId: SHA, before: [pipe], after: [shorter] }, list, scaleOf), list, scaleOf);
    const after = apply(list, op);
    expect(after.map((m) => m.id)).toEqual([pipe.id, h.id, left.id]);
    expect(apply(after, invertOp(op))).toEqual(list);
  });

  it("other edits are left as they are", () => {
    const op: DocOp = { kind: "markups.update", documentId: SHA, before: [other], after: [{ ...other, locked: true }] };
    expect(withWallEffects(op, all, scaleOf)).toBe(op);
    expect([...attachedWalls(all, scaleOf)]).toEqual([left.id, up.id]);
  });
});

describe("the wall end", () => {
  const h = head(1500, 1900);
  const left = wall(1500, 1900, 0, 1900);
  it("stays on its line and stops at the drawing's lines", () => {
    const to = (x: number, y: number) => ({ x: x / k, y: y / k });
    expect(mm(withWallEnd(left, to(400, 2300), [], 100, s))).toEqual([[1500, 1900], [400, 1900]]);
    expect(mm(withWallEnd(left, to(400, 2300), [1500, 1180, 1060], 100, s))[1]).toEqual([440, 1900]);
    expect(mm(withWallEnd(left, to(3000, 1900), [], 100, s))[1]).toEqual([3000, 1900]);
    expect(mm(withWallEnd(left, to(1490, 1900), [], 100, s))[1]).toEqual([1450, 1900]);
  });

  it("is red over the class's maximum", () => {
    const color = (m: WallDimension) => wallsChecked([m], [h], rule, scaleOf)[0].style.color;
    expect(color(left)).toBe(left.style.color);
    expect(color(wall(1500, 1900, 1500, 4000))).toBe("#c8243a");
  });
});
