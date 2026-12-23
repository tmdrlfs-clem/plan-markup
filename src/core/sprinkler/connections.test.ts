import { describe, expect, it } from "vitest";

import { factorForRatio } from "@/core/calibration/calibration";
import { markupSchema, type PipeConnect } from "@/core/schema/markup";

import { connectionMarkups, connectionsOf } from "./connections";
import { openDimensions } from "./dimensions";
import { headCentre, manualHead, toMm, type HeadMarkup } from "./heads";
import { PIPE_STYLE, pipeEffects, pipeWithHeads, type PipeMarkup } from "./pipes";
import { NZS4541_V1 } from "./rules/rules";

const k = factorForRatio(100);
const s = { x: k, y: k };
const PAGE = `${"a".repeat(64)}:0`;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let n = 0;
/** A pipe between two places in mm that joins heads. */
const pipe = (a: [number, number], b: [number, number], connect?: PipeConnect): PipeMarkup => ({
  id: id(++n),
  pageId: PAGE,
  createdAt: "",
  type: "line",
  style: PIPE_STYLE,
  points: [
    { x: a[0] / k, y: a[1] / k },
    { x: b[0] / k, y: b[1] / k },
  ],
  pipe: { spacing: 4000, ...(connect ? { connect } : {}) },
});
const head = (x: number, y: number): HeadMarkup => manualHead({ x, y }, PAGE, null, "OH1", s, id(++n), "");
const flexi: PipeConnect = { kind: "flexi", reach: 1500 };
const branch: PipeConnect = { kind: "branch", reach: 1500 };
const near = (p: { x: number; y: number }, x: number, y: number) => expect(Math.hypot(p.x - x, p.y - y)).toBeLessThan(1);

describe("connectionsOf", () => {
  it("joins every head within the pipe's reach that is on no pipe", () => {
    const p = pipe([0, 0], [10000, 0], branch);
    const heads = [head(1000, 1200), head(5000, -1400), head(9000, 1600), head(3000, 0)];
    const found = connectionsOf([p], heads, s);
    expect(found.map((c) => c.head)).toEqual([heads[0], heads[1]]);
    expect(found.map((c) => Math.round(c.t))).toEqual([1000, 5000]);
    expect(found.map((c) => Math.round(c.side))).toEqual([1200, -1400]);
  });

  it("a head between two pipes joins the nearer one, and never one that does not connect or is on another page", () => {
    const a = pipe([0, 0], [10000, 0], branch);
    const b = pipe([0, 2000], [10000, 2000], branch);
    const plain = pipe([0, 1300], [10000, 1300]);
    expect(connectionsOf([a, b, plain], [head(5000, 1100)], s)[0].pipe).toBe(b);
    expect(connectionsOf([plain], [head(5000, 1100)], s)).toEqual([]);
    expect(connectionsOf([a], [{ ...head(5000, 1100), pageId: `${"a".repeat(64)}:1` }], s)).toEqual([]);
  });

  it("a branch runs straight to the nearest point of the pipe, its end for a head past it", () => {
    const p = pipe([0, 0], [10000, 0], branch);
    const [c, past] = connectionsOf([p], [head(4000, 1000), head(10600, 800)], s);
    expect(c.line).toHaveLength(2);
    near(c.line[0], 4000, 0);
    near(c.line[1], 4000, 1000);
    near(past.line[0], 10000, 0);
  });

  it("a flexi leaves the pipe square to it, away from the head's foot, and ends at the head", () => {
    const p = pipe([0, 0], [10000, 0], flexi);
    const [c] = connectionsOf([p], [head(4000, 1000)], s);
    expect(c.line.length).toBeGreaterThan(8);
    near(c.line[0], 4600, 0);
    near(c.line[c.line.length - 1], 4000, 1000);
    const [a, b] = c.line;
    expect(Math.abs(b.x - a.x)).toBeLessThan(0.2 * Math.abs(b.y - a.y));
    // It stays on the pipe near an end, and a head in line past the end is joined straight.
    const [short, inLine] = connectionsOf([pipe([0, 0], [500, 0], flexi)], [head(250, 1200), head(1200, 0)], s);
    expect(short.line[0].x).toBeGreaterThanOrEqual(-1);
    expect(short.line[0].x).toBeLessThanOrEqual(501);
    expect(inLine.line).toHaveLength(2);
  });

  it("its markups are valid, coloured as the pipe and on its layer", () => {
    const p = { ...pipe([0, 0], [10000, 0], flexi), layerId: id(900) };
    const made = connectionMarkups(connectionsOf([p, pipe([0, 5000], [9000, 5000], branch)], [head(4000, 1000), head(4000, 4000)], s), s);
    expect(made.map((m) => m.type)).toEqual(["polyline", "line"]);
    expect(made.map((m) => m.subject)).toEqual(["Flexi hose", "Branch pipe"]);
    expect(made[0].layerId).toBe(id(900));
    for (const m of made) expect(markupSchema.safeParse({ ...m, createdAt: "2026-12-23T00:00:00.000Z" }).success).toBe(true);
    expect(new Set(made.map((m) => m.id)).size).toBe(2);
  });
});

describe("a pipe that connects heads", () => {
  it("brings up none of its own, drawn or pulled longer", () => {
    const made = pipeWithHeads({ x: 0, y: 0 }, { x: 300, y: 0 }, PAGE, { spacing: 4000, first: 0, connect: flexi }, "OH1", s, "");
    expect(made).toHaveLength(1);
    expect(made[0].pipe).toEqual({ spacing: 4000, connect: flexi });
    const p = pipe([0, 0], [5000, 0], flexi);
    const longer: PipeMarkup = { ...p, points: [p.points[0], { x: 20000 / k, y: 0 }] };
    expect(pipeEffects([p], [longer], [p, head(1000, 0)], () => s).added).toEqual([]);
  });

  it("shows the distances between its heads along the pipe, once, red over the maximum", () => {
    const rule = () => NZS4541_V1.hazards.OH1;
    const p = pipe([0, 0], [16000, 0], flexi);
    // One row beside the pipe: at the heads.
    const row = [head(1000, 1000), head(4500, 1000), head(9000, 1000)];
    const dims = openDimensions([p], row, rule, s);
    expect(dims.map((d) => [Math.round(d.b.x - d.a.x), d.bad, Math.round(d.a.y)])).toEqual([
      [3500, false, 1000],
      [4500, true, 1000],
    ]);
    // Heads either side of it, staggered: along the pipe.
    const both = [head(1000, 1200), head(3100, -1200), head(7000, 1200)];
    const chain = openDimensions([p], both, rule, s).filter((d) => d.pipes.length > 0);
    expect(chain.map((d) => [Math.round(d.b.x - d.a.x), Math.round(d.a.y), d.offset])).toEqual([
      [2100, 0, true],
      [3900, 0, true],
    ]);
  });

  it("a branch shows its length; heads opposite each other are one place along the pipe, with the distance across", () => {
    const p = pipe([0, 0], [16000, 0], branch);
    const heads = [head(1000, 1200), head(1000, -1200), head(4000, 1200), head(4000, -1200)];
    const dims = openDimensions([p], heads, () => NZS4541_V1.hazards.OH1, s);
    const lengths = dims.map((d) => Math.round(Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y))).sort((a, b) => a - b);
    expect(lengths).toEqual([1200, 1200, 1200, 1200, 2400, 3000]);
    near(toMm(headCentre(heads[0]), s), 1000, 1200);
  });
});
