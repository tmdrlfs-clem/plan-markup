import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createCanvas } from "@napi-rs/canvas";
import { PDFDocument, PDFName, rgb } from "@cantoo/pdf-lib";
import { AnnotationMode, getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

import { DEFAULT_MARKUP_STYLE, type Markup } from "@/core/schema/markup";

import { changeColourPdf, exportJobPdf, unflattenPdf } from "../export/export";
import { exportJob } from "../export/from-app";
import { assemblePdf } from "./page-edit";
import { changeColour } from "./grey";

const FIXTURES = path.join(__dirname, "..", "..", "..", "fixtures", "pdf");
const fixture = (name: string) => new Uint8Array(readFileSync(path.join(FIXTURES, name)));

/** Page 1 drawn by the viewer's library: the pixels, and how far each is from grey at most. */
async function draw(bytes: Uint8Array, scale = 1) {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 });
  const page = await (await task.promise).getPage(1);
  const viewport = page.getViewport({ scale });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const ctx = canvas.getContext("2d");
  await page.render({
    canvas: canvas as unknown as HTMLCanvasElement,
    canvasContext: ctx as unknown as CanvasRenderingContext2D,
    viewport,
    annotationMode: AnnotationMode.ENABLE,
    background: "#ffffff",
  }).promise;
  const { data, width } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let colour = 0;
  for (let i = 0; i < data.length; i += 4) colour = Math.max(colour, Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]));
  await task.destroy();
  return { colour, data, at: (x: number, y: number) => [...data.slice((y * width + x) * 4, (y * width + x) * 4 + 3)] };
}

/** Two pages: red, yellow, black, and nothing at (190, 10). */
async function coloured(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < 2; i++) {
    const page = doc.addPage([200, 100]);
    page.drawRectangle({ x: 10, y: 10, width: 40, height: 80, color: rgb(1, 0, 0) });
    page.drawRectangle({ x: 60, y: 10, width: 40, height: 80, color: rgb(1, 1, 0) });
    page.drawRectangle({ x: 110, y: 10, width: 40, height: 80, color: rgb(0, 0, 0) });
  }
  return doc.save();
}

describe("Remove colour", () => {
  it("draws the page in greys as light as its colours, the paper still white and black still black", async () => {
    const before = await coloured();
    expect((await draw(before)).colour).toBe(255);
    const out = await changeColourPdf(before, "remove");
    expect(out?.done).toBe("removed");
    const page = await draw(out!.bytes);
    expect(page.colour).toBeLessThanOrEqual(2);
    expect(page.at(190, 10)).toEqual([255, 255, 255]);
    expect(page.at(130, 50)).toEqual([0, 0, 0]);
    const [red] = page.at(30, 50);
    const [yellow] = page.at(80, 50);
    expect(red).toBeGreaterThan(50);
    expect(red).toBeLessThan(110);
    expect(yellow).toBeGreaterThan(210);
    expect(yellow).toBeLessThan(250);
  });

  it("restore puts every page's content back exactly, also after the grey PDF was saved and opened", async () => {
    const before = await coloured();
    const grey = (await changeColourPdf(before, "remove"))!.bytes;
    const back = await changeColourPdf(grey, "restore");
    expect(back?.done).toBe("restored");
    const [first, last] = [await draw(before), await draw(back!.bytes)];
    expect(Buffer.from(last.data).equals(Buffer.from(first.data))).toBe(true);
    const doc = await PDFDocument.load(back!.bytes);
    for (const page of doc.getPages()) expect(page.node.get(PDFName.of("PlanMarkupGrey"))).toBeUndefined();
    expect(Buffer.from(back!.bytes).toString("latin1")).not.toMatch(/PmGrey|PmWhite/);
    expect(await changeColourPdf(back!.bytes, "restore")).toBeNull();
  });

  it("toggle removes, then restores; remove a second time changes nothing", async () => {
    const doc = await PDFDocument.load(await coloured());
    expect(changeColour(doc, "toggle")).toBe("removed");
    expect(changeColour(doc, "remove")).toBeNull();
    expect(changeColour(doc, "toggle")).toBe("restored");
    expect(changeColour(doc, "toggle")).toBe("removed");
  });

  it("a coloured page added to a grey drawing goes grey next, the grey ones as they are", async () => {
    const grey = (await changeColourPdf(await coloured(), "remove"))!.bytes;
    const doc = await PDFDocument.load(grey);
    doc.addPage([50, 50]).drawRectangle({ x: 0, y: 0, width: 50, height: 50, color: rgb(0, 1, 0) });
    expect(changeColour(doc, "toggle")).toBe("removed");
    expect(changeColour(doc, "remove")).toBeNull();
    const only = await PDFDocument.create();
    const [copied] = await only.copyPages(doc, [2]);
    only.addPage(copied);
    expect((await draw(await only.save())).colour).toBeLessThanOrEqual(2);
  });

  it("pages moved to another PDF bring their colour back there", async () => {
    const grey = (await changeColourPdf(await coloured(), "remove"))!.bytes;
    const moved = await assemblePdf([grey], [{ source: 0, pageIndex: 1 }]);
    expect((await draw(moved.bytes)).colour).toBeLessThanOrEqual(2);
    const back = await changeColourPdf(moved.bytes, "restore");
    expect(back?.done).toBe("restored");
    expect((await draw(back!.bytes)).colour).toBe(255);
  });

  it.each([false, true])("annotations another program left are drawn in grey and come back as they were (nothing else on the page: %s)", async (alone) => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([200, 100]);
    if (!alone) page.drawRectangle({ x: 10, y: 10, width: 40, height: 80, color: rgb(1, 0, 0) });
    const { context } = doc;
    const square = (fill: string) =>
      context.obj({
        Type: "Annot",
        Subtype: "Square",
        Rect: [100, 20, 160, 80],
        F: 4,
        AP: { N: context.register(context.stream(`${fill} rg 0 0 30 30 re f`, { Type: "XObject", Subtype: "Form", BBox: [0, 0, 30, 30] })) },
      });
    const link = context.register(context.obj({ Type: "Annot", Subtype: "Link", Rect: [0, 0, 10, 10], Border: [0, 0, 0] }));
    // One in the usual way, one written straight into the list.
    page.node.set(PDFName.of("Annots"), context.obj([link, context.register(square("0 0 1")), square("0 0.6 0")]));
    const before = await doc.save();
    expect((await draw(before)).at(130, 50)).toEqual([0, 153, 0]);

    const grey = (await changeColourPdf(before, "toggle"))!;
    expect(grey.done).toBe("removed");
    const shown = await draw(grey.bytes);
    expect(shown.colour).toBeLessThanOrEqual(2);
    expect(shown.at(130, 50)[0]).toBeGreaterThan(60);
    expect(shown.at(130, 50)[0]).toBeLessThan(120);
    expect((await PDFDocument.load(grey.bytes)).getPage(0).node.Annots()!.size()).toBe(1);

    const back = (await changeColourPdf(grey.bytes, "toggle"))!;
    expect(back.done).toBe("restored");
    expect((await PDFDocument.load(back.bytes)).getPage(0).node.Annots()!.size()).toBe(3);
    expect(Buffer.from(back.bytes).toString("latin1")).not.toMatch(/PmGrey|PmWhite|PlanMarkupGrey|FlatAp/);
    const [first, last] = [await draw(before), await draw(back.bytes)];
    expect(Buffer.from(last.data).equals(Buffer.from(first.data))).toBe(true);
  });

  it("what is flattened later goes grey next; Unflatten takes it out of the grey drawing, whose colour can still come back", async () => {
    const base = (await changeColourPdf(await coloured(), "remove"))!.bytes;
    const sha = "a".repeat(64);
    const markup = {
      id: "00000000-0000-7000-8000-000000000001",
      pageId: `${sha}:0`,
      createdAt: "2026-12-30T00:00:00Z",
      style: { ...DEFAULT_MARKUP_STYLE, color: "#0000ff", width: 6 },
      type: "rectangle",
      points: [
        { x: 160, y: 90 },
        { x: 190, y: 90 },
        { x: 190, y: 60 },
        { x: 160, y: 60 },
      ],
    } as Markup;
    const job = exportJob({ markups: [markup], layers: [], pages: [{ pageIndex: 0, pageId: `${sha}:0`, calibration: null, userUnit: 1 }], author: "Kim", images: new Map(), includeHidden: true });
    const flat = (await exportJobPdf(base, job, new Date("2026-12-30T00:00:00Z"), { flatten: true, record: { version: 1, markups: [{ pageIndex: 0, markup }], layers: [], calibrations: [] } })).bytes;
    expect((await draw(flat)).colour).toBeGreaterThan(200);
    const again = await changeColourPdf(flat, "toggle");
    expect(again?.done).toBe("removed");
    expect((await draw(again!.bytes)).colour).toBeLessThanOrEqual(2);
    const out = await unflattenPdf(again!.bytes);
    const grey = await draw(out!.bytes);
    expect(grey.colour).toBeLessThanOrEqual(2);
    expect(grey.at(160, 25)).toEqual([255, 255, 255]);
    const back = await changeColourPdf(out!.bytes, "restore");
    const [first, last] = [await draw(await coloured()), await draw(back!.bytes)];
    expect(Buffer.from(last.data).equals(Buffer.from(first.data))).toBe(true);
  });

  it.each(["export-sample.pdf", "image-only.pdf", "vector-a3.pdf", "wasm-images.pdf", "search.pdf"])("%s: no colour is left, and it comes back as it was", async (name) => {
    const before = fixture(name);
    const out = await changeColourPdf(before, "remove");
    expect((await draw(out!.bytes)).colour).toBeLessThanOrEqual(2);
    const back = await changeColourPdf(out!.bytes, "restore");
    const [first, last] = [await draw(before), await draw(back!.bytes)];
    expect(Buffer.from(last.data).equals(Buffer.from(first.data))).toBe(true);
  });
});
