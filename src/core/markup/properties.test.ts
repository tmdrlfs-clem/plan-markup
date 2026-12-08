import { describe, expect, it } from "vitest";

import { DEFAULT_MARKUP_STYLE, markupSchema, type Markup } from "@/core/schema/markup";

import { dashFor, endsOf, fieldsOf, formatOf, lineStyleOf, sharedFields, sharedValue, sizeLabel, subjectOf, withChange, withFormat } from "./properties";

const BOX = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 50 },
  { x: 0, y: 50 },
];
let n = 0;
function make(type: string, extra: Record<string, unknown> = {}): Markup {
  n++;
  const points = type === "line" || type === "length" ? BOX.slice(0, 2) : BOX;
  return markupSchema.parse({ id: `00000000-0000-7000-8000-${String(n).padStart(12, "0")}`, pageId: "doc:0", createdAt: "2026-11-05T00:00:00.000Z", style: DEFAULT_MARKUP_STYLE, type, points, ...extra });
}

describe("markup properties (Story 5.10)", () => {
  it("each type has its fields", () => {
    expect([...fieldsOf(make("rectangle"))].sort()).toEqual(["color", "comment", "fill", "highlight", "label", "lineStyle", "opacity", "status", "subject", "width"]);
    expect(fieldsOf(make("line")).has("fill")).toBe(false);
    expect([...fieldsOf(make("length"))].sort()).toEqual(["caption", "color", "comment", "fontSize", "highlight", "label", "lineStyle", "opacity", "status", "subject", "textColor", "width"]);
    expect([...fieldsOf(make("text", { text: "A" }))].sort()).toEqual(["border", "color", "comment", "fill", "fontSize", "highlight", "label", "lineStyle", "opacity", "status", "subject", "text", "textColor", "textFormat", "width"]);
    expect(fieldsOf(make("pen")).has("lineStyle")).toBe(false);
    expect(fieldsOf(make("typewriter", { text: "A" })).has("width")).toBe(false);
    expect([...fieldsOf(make("image", { src: "data:image/png;base64,AAAA" }))].sort()).toEqual(["comment", "highlight", "label", "opacity", "status", "subject"]);
  });

  it("a selection shares the fields all have, in the panel's order; text only for one", () => {
    const text = make("text", { text: "A" });
    expect(sharedFields([make("rectangle"), make("line")])).toEqual(["subject", "label", "status", "comment", "color", "width", "lineStyle", "opacity", "highlight"]);
    expect(sharedFields([text])).toContain("text");
    expect(sharedFields([text, make("text", { text: "B" })])).not.toContain("text");
    expect(sharedFields([])).toEqual([]);
    expect(sizeLabel([text])).toBe("Font size");
    expect(sizeLabel([make("length")])).toBe("Caption size");
    expect(sizeLabel([text, make("length")])).toBe("Text size");
  });

  it("a line style sets a dash at the line's width, follows width changes and is copied by the format painter", () => {
    const dashed = withChange(make("rectangle"), { lineStyle: "dashed" });
    expect(dashed.style.dash).toEqual([4, 2]);
    expect(lineStyleOf(dashed.style.dash, dashed.style.width)).toBe("dashed");
    const wide = withChange(dashed, { width: 3 });
    expect(wide.style.dash).toEqual([12, 6]);
    expect(lineStyleOf(wide.style.dash, 3)).toBe("dashed");
    expect(withChange(wide, { lineStyle: "solid" }).style.dash).toBeUndefined();
    expect(lineStyleOf([3, 1, 7], 1)).toBe("custom");
    // A hairline's dashes stay visible.
    expect(dashFor("dotted", 0.25)).toEqual([1, 1.5]);
    // Format painter: the dash and a text box's cloud border go with the format.
    const cloud = withChange(make("text", { text: "A" }), { cloud: true, lineStyle: "dashdot" });
    expect(cloud.style.cloud).toBe(true);
    const painted = withFormat(make("text", { text: "B" }), formatOf(cloud));
    expect(painted.style.cloud).toBe(true);
    expect(painted.style.dash).toEqual(cloud.style.dash);
    expect(withFormat(cloud, formatOf(make("text", { text: "C" }))).style.cloud).toBeUndefined();
    // A line style on a markup with none is ignored; a border only on a text box.
    const pen = make("pen");
    expect(withChange(pen, { lineStyle: "dashed" })).toBe(pen);
    const rect = make("rectangle");
    expect(withChange(rect, { cloud: true })).toBe(rect);
    expect(markupSchema.safeParse(wide).success).toBe(true);
  });

  it("an area can be filled", () => {
    expect(fieldsOf(make("area")).has("fill")).toBe(true);
  });

  it("a value shared or mixed; the subject defaults to the type's name", () => {
    const a = make("rectangle");
    const b = withChange(make("rectangle"), { color: "#0000ff" });
    expect(sharedValue([a, a], (m) => m.style.color, null)).toBe("#ff0000");
    expect(sharedValue([a, b], (m) => m.style.color, null)).toBeNull();
    expect(subjectOf(a)).toBe("Rectangle");
    expect(subjectOf(withChange(a, { subject: " Riser " }))).toBe("Riser");
  });

  it("a change applies the fields the markup has; nothing changed: the same object", () => {
    const line = make("line");
    expect(withChange(line, { color: "#ff0000" })).toBe(line);
    expect(withChange(line, { fill: "#00ff00" })).toBe(line);
    const rect = withChange(make("rectangle"), { fill: "#00ff00", width: 3, opacity: 0.5 });
    expect(rect.style).toEqual({ ...DEFAULT_MARKUP_STYLE, fill: "#00ff00", width: 3, opacity: 0.5 });
    // Fill none and opacity 100 % drop the fields; the subject back to the type's name drops it too.
    const back = withChange(withChange(rect, { subject: "Tank" }), { fill: null, opacity: 1, subject: "Rectangle" });
    expect(back.style).toEqual({ ...DEFAULT_MARKUP_STYLE, width: 3 });
    expect("subject" in back).toBe(false);
    expect(markupSchema.safeParse(back).success).toBe(true);
    const text = withChange(make("text", { text: "A" }), { text: "B", fontSize: 14 });
    expect(text.type === "text" && text.text).toBe("B");
    expect(text.style.fontSize).toBe(14);
  });

  it("a copied format applies the style fields the target has", () => {
    const source = withChange(make("rectangle"), { color: "#0000ff", width: 4, fill: "#ffff00", opacity: 0.5 });
    const line = withFormat(make("line"), formatOf(source));
    expect(line.style).toEqual({ ...DEFAULT_MARKUP_STYLE, color: "#0000ff", width: 4, opacity: 0.5 });
    // No fill in the format: a filled target loses its fill.
    const filled = withChange(make("ellipse"), { fill: "#00ff00" });
    expect(withFormat(filled, formatOf(make("line"))).style.fill).toBeUndefined();
  });
});

describe("text format bar (founder 2026-11-21)", () => {
  it("sets and clears the face, bold, italic, underline, strikethrough and alignment of text only", () => {
    const box = make("text", { text: "Hi" });
    const bold = withChange(box, { font: "serif", bold: true, underline: true, align: "center" });
    expect(bold.style).toMatchObject({ font: "serif", bold: true, underline: true, align: "center" });
    const plain = withChange(bold, { font: null, bold: false, underline: false, align: null });
    expect(plain.style).toEqual(DEFAULT_MARKUP_STYLE);
    // A line has no text: unchanged (the same object).
    const line = make("line");
    expect(withChange(line, { bold: true, align: "right" })).toBe(line);
  });

  it("the format painter carries the text format", () => {
    const from = withChange(make("text", { text: "A" }), { italic: true, strike: true, font: "mono" });
    const to = withFormat(make("callout", { text: "B", points: [...BOX, { x: -20, y: -20 }] }), formatOf(from));
    expect(to.style).toMatchObject({ italic: true, strike: true, font: "mono" });
  });

  // Founder 2026-12-09 (Revu's Properties).
  it("line ends: an arrow keeps its head unless changed, a shape like the type's own is not stored", () => {
    const arrow = make("arrow", { points: BOX.slice(0, 2) });
    expect(endsOf(arrow)).toEqual(["None", "ClosedArrow"]);
    const both = withChange(arrow, { lineStart: "Circle" });
    expect(both.style.lineStart).toBe("Circle");
    expect(endsOf(both)).toEqual(["Circle", "ClosedArrow"]);
    expect(withChange(both, { lineEnd: "ClosedArrow" })).toBe(both);
    expect(withChange(both, { lineStart: null }).style.lineStart).toBeUndefined();
    expect(endsOf(make("dimension", { points: [BOX[0], BOX[1], BOX[2]] }))).toEqual(["ClosedArrow", "ClosedArrow"]);
    // A rectangle has no ends: the change leaves it alone.
    const rect = make("rectangle");
    expect(withChange(rect, { lineEnd: "Diamond" })).toBe(rect);
  });

  it("label and comment: trimmed, empty removes; text colour, highlight and a hidden caption", () => {
    const m = withChange(make("length"), { label: "  P1 ", comment: "check on site", textColor: "#0000ff", highlight: true, hideCaption: true });
    expect(m).toMatchObject({ label: "P1", comment: "check on site" });
    expect(m.style).toMatchObject({ textColor: "#0000ff", highlight: true, hideCaption: true });
    expect(markupSchema.safeParse(m).success).toBe(true);
    const cleared = withChange(m, { label: "", comment: " ", textColor: null, highlight: false, hideCaption: false });
    expect(cleared.label).toBeUndefined();
    expect(cleared.comment).toBeUndefined();
    expect(cleared.style.textColor).toBeUndefined();
    expect(cleared.style.highlight).toBeUndefined();
    expect(cleared.style.hideCaption).toBeUndefined();
    // A rectangle has no caption or text.
    expect(withChange(make("rectangle"), { textColor: "#0000ff", hideCaption: true }).style).toEqual(DEFAULT_MARKUP_STYLE);
  });

  it("the format painter copies the ends, text colour and highlight", () => {
    const from = withChange(make("line"), { lineEnd: "OpenArrow", highlight: true });
    const to = withFormat(make("polyline", { points: BOX.slice(0, 3) }), formatOf(from));
    expect(to.style).toMatchObject({ lineEnd: "OpenArrow", highlight: true });
  });
});
