import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { coverQuads, drawnBox, fontPoints, typewriterBox } from "@/core/markup/edit-text";
import type { PageText } from "@/core/markup/text-select";
import { markupSchema } from "@/core/schema/markup";
import { buildPageText, type TextItem } from "@/core/search/page-text";
import { setTool, viewerStore, type LayerView } from "@/features/viewer";

import { editorStore, markupsOf, resetEditor } from "./editor-store";
import { installMeasureTools, measurePainter } from "./measure-tool";
import { DELETE_TEXT, EDIT_TEXT, endTextEdit, setTypedText, textEditing } from "./text-tool";
import { activeUndoLabels, clearUndo, undoActive } from "./undo-store";

const SHA = "e".repeat(64);

const view: LayerView = {
  documentId: SHA,
  pageIndex: 0,
  userUnit: 1,
  toDevice: (p) => ({ x: p.x, y: 500 - p.y }),
  devicePerPt: 1,
  dpr: 1,
  width: 0,
  height: 0,
  colors: { halo: "#ffffff", warning: "#8a6400", selection: "#ff7a1a", fontFamily: "sans-serif" },
};

function item(str: string, x: number, y: number, eol = false): TextItem {
  const w = str.length * 6;
  return { str, x, y, width: w, fontSize: 10, quad: [x, y - 2, x + w, y - 2, x + w, y + 8, x, y + 8], eol };
}
const items = [item("ROOM 101 MEETING", 0, 100, true), item("CH +2700", 0, 80)];
const text: PageText = { items, index: buildPageText(items) };
const AT = { documentId: SHA, pageIndex: 0, view, text };

const added = () => markupsOf(editorStore.getState(), SHA);
const undoLabel = () => activeUndoLabels(editorStore.getState(), "t1").undo;

let uninstall: () => void;
beforeEach(() => {
  viewerStore.setState({ tabId: "t1", documentId: SHA, openSeq: 1, pageIndex: 0, calibrations: {} });
  uninstall = installMeasureTools();
  setTool("edittext");
});
afterEach(() => {
  endTextEdit(false);
  uninstall();
  setTool("select");
  resetEditor();
  clearUndo();
  viewerStore.setState({ tabId: null, documentId: null, calibrations: {} });
});

function selectRoom101() {
  measurePainter.textMark!("start", { x: 3, y: 102 }, AT);
  measurePainter.textMark!("end", { x: 33, y: 102 }, AT);
}

describe("Edit text geometry", () => {
  it("covers each glyph box with a margin; the typewriter sits on the text, one line one box high", () => {
    const quad = [
      { x: 0, y: 98 },
      { x: 48, y: 98 },
      { x: 48, y: 108 },
      { x: 0, y: 108 },
    ];
    const [cover] = coverQuads(quad);
    expect(cover[0].x).toBeCloseTo(-1.2);
    expect(cover[0].y).toBeCloseTo(96.8);
    expect(cover[2].x).toBeCloseTo(49.2);
    expect(cover[2].y).toBeCloseTo(109.2);
    const box = typewriterBox(quad)!;
    // Top left, top right, bottom right, bottom left (the screen's).
    expect(box.points).toEqual([
      { x: 0, y: 108 },
      { x: 48, y: 108 },
      { x: 48, y: 98 },
      { x: 0, y: 98 },
    ]);
    expect(box.font).toBeCloseTo(10 / 1.15);
    expect(typewriterBox([])).toBeNull();
  });

  it("a drawn box's text is smaller than the box; sizes stay in range", () => {
    const tl = { x: 0, y: 20 };
    const { cover, font } = drawnBox([tl, { x: 50, y: 20 }, { x: 50, y: 0 }, { x: 0, y: 0 }]);
    expect(cover[3]).toEqual(tl);
    expect(font).toBeCloseTo((20 * 0.8) / 1.15);
    expect(fontPoints(0.01, 1)).toBe(1);
    expect(fontPoints(500, 1)).toBe(144);
    expect(fontPoints(5, 2)).toBe(10);
  });
});

describe("Edit text tool", () => {
  it("selecting words opens the typing with them; new text adds covers and the text as one group, one step", () => {
    selectRoom101();
    const edit = textEditing()!;
    expect(edit.initial).toBe("ROOM 101");
    expect(edit.cover).toHaveLength(1);
    expect(edit.draft).toMatchObject({ type: "typewriter", style: { color: "#000000" } });
    // While typing, the old text is covered (layer 3 fills the cover).
    const fills: unknown[] = [];
    const props: Record<string, unknown> = {};
    const ctx = new Proxy(props, {
      get: (_t, prop: string) =>
        prop in props ? props[prop] : prop === "measureText" ? () => ({ width: 10 }) : () => void (prop === "fill" && fills.push(props.fillStyle)),
      set: (_t, prop: string, value) => ((props[prop] = value), true),
    }) as unknown as CanvasRenderingContext2D;
    measurePainter.paintActive(ctx, view, null);
    expect(fills).toContain("#ffffff");

    setTypedText("ROOM 102");
    expect(endTextEdit(true)).toBe(true);
    const markups = added();
    expect(markups.map((m) => m.type)).toEqual(["whiteout", "typewriter"]);
    expect(markups[1]).toMatchObject({ text: "ROOM 102" });
    expect(markups[0].groupId).toBeDefined();
    expect(markups[0].groupId).toBe(markups[1].groupId);
    for (const m of markups) expect(markupSchema.safeParse(m).success).toBe(true);
    expect(undoLabel()).toBe(EDIT_TEXT);
    undoActive();
    expect(added()).toHaveLength(0);
    expect(viewerStore.getState().tool).toBe("edittext");
  });

  it("unchanged text adds nothing; no text deletes it (covers alone)", () => {
    selectRoom101();
    expect(endTextEdit(true)).toBe(false);
    expect(added()).toHaveLength(0);

    selectRoom101();
    setTypedText("");
    expect(endTextEdit(true)).toBe(true);
    expect(added().map((m) => m.type)).toEqual(["whiteout"]);
    expect(undoLabel()).toBe(DELETE_TEXT);
  });

  it("text over two lines keeps its line break", () => {
    measurePainter.textMark!("start", { x: 60, y: 101 }, AT);
    measurePainter.textMark!("end", { x: 5, y: 81 }, AT);
    expect(textEditing()?.initial).toBe("MEETING\nCH");
    expect(textEditing()?.cover).toHaveLength(2);
  });

  it("a drag from no text draws the box to cover (text drawn as lines); a click there does nothing", () => {
    measurePainter.textMark!("start", { x: 200, y: 300 }, AT);
    measurePainter.textMark!("end", { x: 202, y: 301 }, AT);
    expect(textEditing()).toBeNull();

    measurePainter.textMark!("start", { x: 200, y: 300 }, AT);
    measurePainter.textMark!("end", { x: 260, y: 280 }, AT);
    const edit = textEditing()!;
    expect(edit.initial).toBe("");
    expect(edit.cover).toHaveLength(1);
    setTypedText("NEW");
    endTextEdit(true);
    expect(added().map((m) => m.type)).toEqual(["whiteout", "typewriter"]);
  });
});

describe("Edit text keeps the PDF's face", () => {
  it("the typewriter takes the matched face of the first selected word", () => {
    const faced = [
      { ...item("ROOM 101", 0, 100), face: { name: "ABCDEF+TimesNewRomanPS-BoldMT" } },
      item("CH", 0, 80),
    ];
    const at = { ...AT, text: { items: faced, index: buildPageText(faced) } };
    measurePainter.textMark!("start", { x: 3, y: 102 }, at);
    measurePainter.textMark!("end", { x: 33, y: 102 }, at);
    expect(textEditing()?.draft.style).toMatchObject({ font: "serif", bold: true, color: "#000000" });
  });
});
