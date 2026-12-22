// Pipes with heads (founder 2026-12-22): where heads come up, and what editing a pipe does to them.
import { describe, expect, it } from "vitest";

import { applyMarkupsOp, invertOp, opParts, type DocOp } from "@/core/commands/ops";
import { markupSchema, type Markup } from "@/core/schema/markup";

import { headCentre, isHead, manualHead, type PageScale } from "./heads";
import { PIPE_REACH_MM, headsOnPipe, isPipe, ontoPipe, ontoPipeDelta, pipeHeadIds, pipePositions, pipeWithHeads, withPipeEffects, type PipeMarkup } from "./pipes";

const S: PageScale = { x: 50, y: 50 }; // 1 pt = 50 mm
const scaleOf = () => S;
const PAGE = "doc:0";
let n = 0;
const newId = () => `00000000-0000-7000-8000-${(++n).toString(16).padStart(12, "0")}`;
const pt = (x: number, y: number) => ({ x: x / 50, y: y / 50 }); // from mm
const draw = (from: [number, number], to: [number, number], spacing = 4000, first = 0, there: Markup[] = []) =>
  pipeWithHeads(pt(...from), pt(...to), PAGE, { spacing, first }, "OH1", S, "2026-12-23T00:00:00.000Z", there.filter(isHead), newId);
const xs = (markups: readonly Markup[]) =>
  markups
    .filter(isHead)
    .map((h) => Math.round(headCentre(h).x * 50))
    .sort((a, b) => a - b);
const apply = (list: readonly Markup[], op: DocOp) => opParts(op).reduce<readonly Markup[]>((l, o) => applyMarkupsOp(l, o), list);
const pull = (pipe: PipeMarkup, points: [{ x: number; y: number }, { x: number; y: number }]): DocOp => ({ kind: "markups.update", documentId: "doc", before: [pipe], after: [{ ...pipe, points }] });

describe("heads along a pipe", () => {
  it("come up from the start at the spacing; what is left at the end gets none", () => {
    expect(pipePositions(13000, { spacing: 4000, first: 0 })).toEqual([0, 4000, 8000, 12000]);
    expect(pipePositions(12000, { spacing: 4000, first: 0 })).toEqual([0, 4000, 8000, 12000]);
    expect(pipePositions(13000, { spacing: 4000, first: 1500 })).toEqual([1500, 5500, 9500]);
    expect(pipePositions(1000, { spacing: 4000, first: 1500 })).toEqual([]);
    expect(pipePositions(1000, { spacing: 0, first: 0 })).toEqual([]);
    expect(pipePositions(1e9, { spacing: 100, first: 0 }).length).toBeLessThanOrEqual(500);
  });

  it("a drawn pipe is a valid line markup with its heads on it, the pipe first", () => {
    const all = draw([1000, 2000], [14000, 2000]);
    expect(isPipe(all[0])).toBe(true);
    all.forEach((m) => expect(markupSchema.safeParse(m).success).toBe(true));
    expect(markupSchema.parse(all[0])).toMatchObject({ pipe: { spacing: 4000 }, subject: "Sprinkler pipe" });
    expect(xs(all)).toEqual([1000, 5000, 9000, 13000]);
    expect(all.filter(isHead).every((h) => h.head.kind === "manual" && h.head.hazard === "OH1")).toBe(true);
  });

  it("a pipe that runs on from another's last head does not put a second head there", () => {
    const one = draw([0, 0], [8000, 0]);
    const two = draw([8000, 0], [16000, 0], 4000, 0, one);
    expect(xs(two)).toEqual([12000, 16000]);
  });

  it("a head placed or dragged near a pipe goes onto it, farther away it stays", () => {
    const [pipe] = draw([0, 0], [8000, 0]);
    const near = ontoPipe(pt(2000, PIPE_REACH_MM - 10), [pipe], S);
    expect(near.x * 50).toBeCloseTo(2000);
    expect(near.y * 50).toBeCloseTo(0);
    const far = pt(2000, PIPE_REACH_MM + 10);
    expect(ontoPipe(far, [pipe], S)).toBe(far);
    const d = ontoPipeDelta(pt(4000, 0), pt(500, 100), [pipe], S);
    expect(d.x * 50).toBeCloseTo(500);
    expect(d.y * 50).toBeCloseTo(0);
    const off = pt(0, 900);
    expect(ontoPipeDelta(pt(4000, 0), off, [pipe], S)).toBe(off);
  });
});

describe("editing a pipe", () => {
  const free = manualHead({ x: 5000, y: 3000 }, PAGE, null, "OH1", S, newId(), "t");

  it("its heads go with it, not the others", () => {
    const list: Markup[] = [...draw([0, 0], [8000, 0]), free];
    const pipe = list[0] as PipeMarkup;
    expect(pipeHeadIds([pipe.id], list, scaleOf)).toEqual(list.filter(isHead).filter((h) => h !== free).map((h) => h.id));
    expect(pipeHeadIds([free.id], list, scaleOf)).toEqual([]);
    // Moved up by 1 m by itself (Align, say): the heads follow in the same step, and undo puts it all back.
    const op = withPipeEffects(pull(pipe, [pt(0, 1000), pt(8000, 1000)]), list, scaleOf);
    const after = apply(list, op);
    expect(headsOnPipe(after[0] as PipeMarkup, after, S)).toHaveLength(3);
    expect(headCentre(after.find((m) => m.id === free.id) as typeof free)).toEqual(headCentre(free));
    expect(apply(after, invertOp(op))).toEqual(list);
  });

  it("pulling its end out brings up more heads at its spacing; the others stay", () => {
    const list: Markup[] = [...draw([0, 0], [9000, 0])];
    const op = withPipeEffects(pull(list[0] as PipeMarkup, [pt(0, 0), pt(17000, 0)]), list, scaleOf);
    const after = apply(list, op);
    expect(xs(after)).toEqual([0, 4000, 8000, 12000, 16000]);
    expect(new Set(after.map((m) => m.id)).size).toBe(after.length);
    expect(apply(after, invertOp(op))).toEqual(list);
  });

  it("pulling its start out keeps the heads where they are, measured from the other end", () => {
    const list: Markup[] = [...draw([10000, 0], [18000, 0])];
    const after = apply(list, withPipeEffects(pull(list[0] as PipeMarkup, [pt(1000, 0), pt(18000, 0)]), list, scaleOf));
    expect(xs(after)).toEqual([2000, 6000, 10000, 14000, 18000]);
  });

  it("shortening it takes away the heads past its end; undo brings them back in place", () => {
    const list: Markup[] = [...draw([0, 0], [16000, 0]), free];
    const op = withPipeEffects(pull(list[0] as PipeMarkup, [pt(0, 0), pt(9000, 0)]), list, scaleOf);
    const after = apply(list, op);
    expect(xs(after)).toEqual([0, 4000, 5000, 8000]);
    expect(apply(after, invertOp(op))).toEqual(list);
  });

  it("swinging an end round carries the heads along", () => {
    const list: Markup[] = [...draw([0, 0], [8000, 0])];
    const after = apply(list, withPipeEffects(pull(list[0] as PipeMarkup, [pt(0, 0), pt(0, 8000)]), list, scaleOf));
    const ys = after.filter(isHead).map((h) => Math.round(headCentre(h).y * 50));
    expect(ys).toEqual([0, 4000, 8000]);
  });

  it("an edit that carries the heads itself, or touches no pipe, is left as it is", () => {
    const list: Markup[] = [...draw([0, 0], [8000, 0])];
    const all: DocOp = { kind: "markups.update", documentId: "doc", before: list, after: list.map((m) => ({ ...m, points: m.points.map((p) => ({ x: p.x + 1, y: p.y })) }) as Markup) };
    expect(withPipeEffects(all, list, scaleOf)).toBe(all);
    const head: DocOp = { kind: "markups.update", documentId: "doc", before: [list[1]], after: [list[1]] };
    expect(withPipeEffects(head, list, scaleOf)).toBe(head);
    const style: DocOp = { kind: "markups.update", documentId: "doc", before: [list[0]], after: [{ ...list[0], style: { ...list[0].style, width: 3 } }] };
    expect(withPipeEffects(style, list, scaleOf)).toBe(style);
  });
});
