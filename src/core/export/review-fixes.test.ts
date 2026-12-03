// Full review 2026-12-03: what the saved PDF must keep as the screen shows it.

import { describe, expect, it } from "vitest";

import { markupAppearance } from "./appearance";
import type { Markup, Quad } from "./model";
import { CALIBRATION } from "./sample-set";

const base = { id: "x", subject: "s", author: "a", color: [1, 0, 0] as [number, number, number], width: 1 };
const text = { fontSize: 10, textColor: [0, 0, 0] as [number, number, number] };
const shown = (m: Markup) => markupAppearance(m, CALIBRATION).form;
const tj = (content: string) => [...content.matchAll(/\((.*?)\) Tj/g)].map((x) => x[1]);

describe("saved text (F7, F11)", () => {
  it("wraps a text box's words to its width, as the screen does", () => {
    const words = "Relocate this sprinkler head 300 mm north to clear the new duct run";
    const form = shown({ ...base, ...text, type: "textBox", rect: [0, 0, 160, 80], text: words });
    const lines = tj(form.content);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join(" ")).toBe(words);
  });

  it("writes a box's text along its corners (a sheet shown at /Rotate 270)", () => {
    // As read: top left (300, 300), top right (300, 500) — the lines run up the page.
    const frame: Quad = [[300, 300], [300, 500], [360, 500], [360, 300]];
    const form = shown({ ...base, ...text, type: "textBox", rect: [300, 300, 360, 500], frame, text: "HELLO" });
    expect(form.content).toMatch(/^q\n0 1 -1 0 360 300 cm/m);
    expect(tj(form.content)).toEqual(["HELLO"]);
  });

  it("sets text a little smaller rather than clip it when the PDF face runs longer", () => {
    const form = shown({ ...base, ...text, type: "textBox", rect: [0, 0, 60, 30], text: "One two three four five" });
    const size = Number(/\/\w+ ([\d.]+) Tf/.exec(form.content)![1]);
    expect(size).toBeLessThan(10);
    expect(size).toBeGreaterThanOrEqual(7);
  });
});

describe("saved pictures and strokes (F4, F8, F15)", () => {
  it("draws an image onto its corners (turned)", () => {
    const image = { width: 1, height: 1, rgb: new Uint8Array([0, 0, 0]) };
    // Turned a quarter clockwise: its top runs down the page.
    const corners: Quad = [[50, 0], [50, -100], [0, -100], [0, 0]];
    const form = shown({ ...base, type: "imageStamp", rect: [0, -100, 50, 0], corners, image });
    expect(form.content).toContain("0 -100 50 0 0 0 cm");
  });

  it("writes a freehand highlight multiplied over the sheet", () => {
    const form = shown({ ...base, opacity: 0.4, type: "pen", strokes: [[[0, 0], [10, 0]]], multiply: true });
    expect(Object.values(form.extGStates)).toContainEqual({ BM: "Multiply", ca: 0.4, CA: 0.4 });
  });

  it("leaves an area's holes open and fills it under its opacity", () => {
    const form = shown({ ...base, fill: [0, 0, 1], opacity: 0.5, type: "area", points: [[0, 0], [100, 0], [100, 100], [0, 100]], holes: [[[40, 40], [60, 40], [60, 60]]] });
    expect(form.content).toContain("f*");
    expect(Object.values(form.extGStates)).toContainEqual({ ca: 0.175 });
  });
});

describe("saved captions (F12)", () => {
  it("are written at the Caption size, where the user moved them", () => {
    const at = (m: Markup) => {
      const f = shown(m);
      const [, size] = /\/Helv ([\d.]+) Tf/.exec(f.content)!;
      const tm = /([-\d. ]+) Tm/.exec(f.content)![1]!.trim().split(" ").map(Number);
      return { size: Number(size), x: tm[4]!, y: tm[5]! };
    };
    const line = { ...base, type: "length" as const, from: [0, 0] as [number, number], to: [200, 0] as [number, number], valueText: "5 m" };
    const plain = at(line);
    expect(plain.size).toBe(7);
    const big = at({ ...line, labelSize: 14 });
    expect(big.size).toBe(14);
    const movedBy = at({ ...line, labelOffset: [30, 20] });
    expect(movedBy.x - plain.x).toBeCloseTo(30, 6);
    expect(movedBy.y - plain.y).toBeCloseTo(20, 6);
  });

  it("read upright on a page shown turned (/Rotate 90)", () => {
    const f = shown({ ...base, type: "area", points: [[0, 0], [100, 0], [100, 100], [0, 100]], valueText: "1 m²", pageRotate: 90 });
    const tm = /([-\d. ]+) Tm/.exec(f.content)![1]!.trim().split(" ").map(Number);
    expect(tm[0]).toBeCloseTo(0, 6);
    expect(tm[1]).toBeCloseTo(1, 6);
  });

  it("draws a count as circles with its number, as on screen", () => {
    const f = shown({ ...base, type: "count", points: [[10, 10], [50, 10]], valueText: "2" });
    expect((f.content.match(/ c\n/g) ?? []).length).toBeGreaterThanOrEqual(8);
    expect(tj(f.content)).toEqual(["2"]);
  });
});
