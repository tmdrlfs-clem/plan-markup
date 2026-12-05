import { readFileSync } from "node:fs";
import { join } from "node:path";

import { PDFDocument } from "@cantoo/pdf-lib";
import { afterEach, describe, expect, it } from "vitest";

import { metricsOf } from "../../../scripts/gen-font-metrics.mjs";
import { exportPdf } from "../export/export";
import { markupAppearance } from "../export/appearance";
import type { ExportDocument, Markup } from "../export/model";
import { EMBEDDED_FONT_IDS } from "./font-families";
import { EMBEDDED_FACES } from "./font-metrics";
import { setFontSource } from "./embedded-fonts";
import { pdfFace } from "./std-fonts";

const PUBLIC = join(__dirname, "../../../public");
const fromDisk = async (file: string) => new Uint8Array(readFileSync(join(PUBLIC, file)));

const cal = { xFactor: 1, yFactor: 1, unit: "mm", precision: "0" } as never;
const box = (extra: Partial<Extract<Markup, { type: "textBox" }>>): Markup =>
  ({ id: "t", subject: "Text box", author: "A", color: [1, 0, 0], width: 1, type: "textBox", rect: [10, 10, 210, 50], text: "Hello", fontSize: 10, textColor: [1, 0, 0], ...extra }) as Markup;

async function blank(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([300, 200]);
  return doc.save();
}

/** The PDF's objects as text (uncompressed dictionaries). */
const latin1 = (b: Uint8Array) => Buffer.from(b).toString("latin1");

afterEach(() => setFontSource(null));

describe("bundled free faces (founder 2026-12-05)", () => {
  it("every face's file is bundled and its widths are the ones generated from it", () => {
    for (const id of EMBEDDED_FONT_IDS) {
      for (const m of EMBEDDED_FACES[id]) {
        const read = metricsOf(readFileSync(join(PUBLIC, m.file)));
        expect(read.baseFont).toBe(m.baseFont);
        expect(read.widths).toEqual(m.widths);
      }
    }
    // Arimo is metric-compatible with Arial / Helvetica: the same widths as the standard face.
    expect(pdfFace("arimo").widths).toEqual(pdfFace("sans").widths);
  });

  it("a text box in Roboto names its face and is laid out with its widths", () => {
    const { form } = markupAppearance(box({ font: "roboto", bold: true }), cal);
    expect(Object.values(form.fonts)).toEqual(["Roboto-Bold"]);
  });

  it("a saved PDF carries the face once, as a TrueType font with its file", async () => {
    setFontSource(fromDisk);
    const model: ExportDocument = { calibration: cal, layers: [], markups: [box({ font: "roboto" }), box({ id: "u", font: "roboto", text: "Again" }), box({ id: "v", font: "architects-daughter", italic: true })] };
    const { bytes } = await exportPdf(await blank(), model, { kind: "native", date: new Date("2026-12-05T00:00:00Z") });
    const text = latin1(bytes);
    expect(text.match(/\/BaseFont \/Roboto-Regular/g)).toHaveLength(1);
    expect(text).toMatch(/\/Subtype \/TrueType/);
    expect(text).toMatch(/\/FontFile2 \d+ 0 R/);
    // A face with no italic: its regular.
    expect(text).toMatch(/\/BaseFont \/ArchitectsDaughter-Regular/);
    expect(text).not.toMatch(/\/BaseFont \/Helvetica/);
  });

  it("without its file, the face is written as the standard one it stands in for", async () => {
    setFontSource(async () => null);
    const model: ExportDocument = { calibration: cal, layers: [], markups: [box({ font: "tinos", bold: true })] };
    const { bytes } = await exportPdf(await blank(), model, { kind: "native", date: new Date("2026-12-05T00:00:00Z") });
    const text = latin1(bytes);
    expect(text).toMatch(/\/BaseFont \/Times-Bold/);
    expect(text).not.toMatch(/\/Subtype \/TrueType/);
  });
});
