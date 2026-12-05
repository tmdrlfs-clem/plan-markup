import { PDFDocument } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";

import { handleExportMessage } from "./export.worker";

async function pdf(widths: number[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (const w of widths) doc.addPage([w, 200]);
  return doc.save();
}

describe("export worker: page editing (founder 2026-12-05)", () => {
  it("assembles pages of several PDFs and reports the sources' page counts", async () => {
    const reply = await handleExportMessage({ type: "assemble", reqId: 1, bytes: await pdf([100, 200]), more: [await pdf([300])], picks: [{ allOf: 1 }, { allOf: 0 }] });
    expect(reply.type).toBe("assembled");
    if (reply.type !== "assembled") return;
    expect(reply.sourcePages).toEqual([2, 1]);
    expect((await PDFDocument.load(reply.bytes)).getPages().map((p) => p.getWidth())).toEqual([300, 100, 200]);
  });

  it("refuses a request without picks", async () => {
    const reply = await handleExportMessage({ type: "assemble", reqId: 2, bytes: await pdf([100]), more: [] });
    expect(reply.type).toBe("error");
  });
});
