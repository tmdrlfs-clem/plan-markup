// Story 8.1 (FR60, AR25): the export worker. Request:
// { type: "export", reqId, bytes, job, date, flatten?, notice? } (the base PDF's bytes are
// transferred; `job` comes from core/export/from-app.ts). Reply:
// { type: "exported", reqId, bytes, annotations, flattened, pages } with the new PDF's
// buffer transferred, or { type: "error", reqId, error }. Every message gets
// exactly one reply. pdf-lib never runs on the main thread.
//
// Story 8.3: { type: "print", reqId, bytes, job | null, date, print } draws the
// job's markups in (null: none) and lays the chosen pages on the paper
// (core/export/print.ts); reply { type: "printed", reqId, bytes, sheets, clipped }.
//
// Flatten in place (2026-11-21): "export" with flatten and a `record` keeps what
// Unflatten needs in the PDF; { type: "unflatten", reqId, bytes } takes it out:
// reply { type: "unflattened", reqId, bytes, record } (bytes and record null: nothing to unflatten).
//
// Save (2026-11-24): "export" with a `save` record writes the markups as an incremental
// update (core/export/save-record.ts); { type: "read-save", reqId, bytes } replies
// { type: "save-read", reqId, bytes: null, record } with the record a saved PDF carries.
//
// Page editing (Story 12.1 / 12.3, founder 2026-12-05): { type: "assemble", reqId, bytes, more, picks }
// builds a new PDF from the pages `picks` names of `bytes` (source 0) and `more` (sources 1…)
// (core/pdf/page-edit.ts); reply { type: "assembled", reqId, bytes, sourcePages }.
//
// Remove colour (founder 2026-12-30): { type: "colour", reqId, bytes, change } (core/pdf/grey.ts);
// reply { type: "coloured", reqId, bytes, done } (both null: nothing to change).

import { changeColourPdf, exportJobPdf, unflattenPdf } from "@/core/export/export";
import type { FlattenRecord } from "@/core/export/flatten-record";
import { readSaveRecord, type SaveRecord } from "@/core/export/save-record";
import { PDFDocument } from "@cantoo/pdf-lib";
import type { ExportJob } from "@/core/export/from-app";
import { PAPER_NAMES, printJobPdf, type PrintOptions } from "@/core/export/print";
import type { ColourChange, ColourResult } from "@/core/pdf/grey";
import { assemblePdf, type PagePick } from "@/core/pdf/page-edit";
import { serializeWorkerError, type SerializedWorkerError } from "@/core/worker/error";

export type ExportWorkerRequest =
  | { type: "export"; reqId: number; bytes: Uint8Array | ArrayBuffer; job: ExportJob; date: string; flatten?: boolean; notice?: boolean; record?: FlattenRecord; save?: SaveRecord }
  | { type: "print"; reqId: number; bytes: Uint8Array | ArrayBuffer; job: ExportJob | null; date: string; print: PrintOptions }
  | { type: "unflatten"; reqId: number; bytes: Uint8Array | ArrayBuffer }
  | { type: "colour"; reqId: number; bytes: Uint8Array | ArrayBuffer; change: ColourChange }
  | { type: "read-save"; reqId: number; bytes: Uint8Array | ArrayBuffer }
  | { type: "assemble"; reqId: number; bytes: Uint8Array | ArrayBuffer; more: Uint8Array[]; picks: PagePick[] };

export type ExportWorkerReply =
  | { type: "exported"; reqId: number; bytes: Uint8Array; annotations: number; flattened: number; pages: number }
  | { type: "printed"; reqId: number; bytes: Uint8Array; sheets: number; clipped: number }
  | { type: "unflattened"; reqId: number; bytes: Uint8Array | null; record: FlattenRecord | null }
  | { type: "coloured"; reqId: number; bytes: Uint8Array | null; done: ColourResult | null }
  | { type: "save-read"; reqId: number; bytes: null; record: SaveRecord | null }
  | { type: "assembled"; reqId: number; bytes: Uint8Array; sourcePages: number[] }
  | { type: "error"; reqId: number | null; error: SerializedWorkerError };

function printOptions(value: unknown): PrintOptions {
  const o = (typeof value === "object" && value !== null ? value : {}) as Partial<Record<keyof PrintOptions, unknown>>;
  const pages = Array.isArray(o.pages) && o.pages.every((p) => Number.isInteger(p)) ? (o.pages as number[]) : null;
  if (!pages || !PAPER_NAMES.includes(o.paper as never) || (o.scale !== "fit" && o.scale !== "actual")) throw new TypeError("print must be print options");
  return { pages, paper: o.paper as PrintOptions["paper"], scale: o.scale };
}

/** Handles one message; exported so tests can call it without a real Worker. Always replies. */
export async function handleExportMessage(data: unknown): Promise<ExportWorkerReply> {
  const msg = (typeof data === "object" && data !== null ? data : {}) as Partial<Record<"type" | "reqId" | "bytes" | "job" | "date" | "flatten" | "notice" | "print" | "record" | "save" | "more" | "picks" | "change", unknown>>;
  const reqId = typeof msg.reqId === "number" && Number.isFinite(msg.reqId) ? msg.reqId : null;
  const fail = (e: unknown): ExportWorkerReply => ({ type: "error", reqId, error: serializeWorkerError(e) });
  if (reqId === null) return fail(new TypeError("reqId must be a finite number"));
  if (msg.type !== "export" && msg.type !== "print" && msg.type !== "unflatten" && msg.type !== "colour" && msg.type !== "read-save" && msg.type !== "assemble") return fail(new TypeError("Unknown request type"));
  try {
    const bytes =
      msg.bytes instanceof Uint8Array ? msg.bytes
      : msg.bytes instanceof ArrayBuffer ? new Uint8Array(msg.bytes)
      : undefined;
    if (!bytes) throw new TypeError("bytes must be a Uint8Array or an ArrayBuffer");
    if (msg.type === "assemble") {
      const more = Array.isArray(msg.more) ? msg.more : [];
      if (!more.every((b) => b instanceof Uint8Array)) throw new TypeError("more must be Uint8Arrays");
      if (!Array.isArray(msg.picks)) throw new TypeError("picks must be an array");
      return { type: "assembled", reqId, ...(await assemblePdf([bytes, ...(more as Uint8Array[])], msg.picks as PagePick[])) };
    }
    if (msg.type === "read-save") {
      // Save (save-record.ts): the record a saved PDF carries, if any.
      const doc = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true });
      return { type: "save-read", reqId, bytes: null, record: readSaveRecord(doc) };
    }
    if (msg.type === "colour") {
      if (msg.change !== "remove" && msg.change !== "restore" && msg.change !== "toggle") throw new TypeError("change must be remove, restore or toggle");
      const out = await changeColourPdf(bytes, msg.change);
      return { type: "coloured", reqId, bytes: out?.bytes ?? null, done: out?.done ?? null };
    }
    if (msg.type === "unflatten") {
      const out = await unflattenPdf(bytes);
      return { type: "unflattened", reqId, bytes: out?.bytes ?? null, record: out?.record ?? null };
    }
    const job = msg.job as ExportJob | null | undefined;
    const isJob = (j: typeof job): j is ExportJob => !!j && Array.isArray(j.pages) && Array.isArray(j.layers);
    const parsed = typeof msg.date === "string" ? new Date(msg.date) : new Date();
    const date = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
    if (msg.type === "print") {
      if (job !== null && !isJob(job)) throw new TypeError("job must be an export job or null");
      return { type: "printed", reqId, ...(await printJobPdf(bytes, job, date, printOptions(msg.print))) };
    }
    if (!isJob(job)) throw new TypeError("job must be an export job");
    const record = msg.flatten === true && typeof msg.record === "object" && msg.record !== null ? (msg.record as FlattenRecord) : undefined;
    const save = msg.flatten !== true && typeof msg.save === "object" && msg.save !== null ? (msg.save as SaveRecord) : undefined;
    const out = await exportJobPdf(bytes, job, date, { flatten: msg.flatten === true, notice: msg.notice === true, record, save });
    return { type: "exported", reqId, ...out };
  } catch (e) {
    return fail(e);
  }
}

type WorkerScope = {
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  postMessage(message: unknown, transfer: Transferable[]): void;
};

declare const WorkerGlobalScope: (new () => unknown) | undefined;

// Wire up only inside a real worker (not in Vitest/Node).
if (typeof WorkerGlobalScope !== "undefined" && globalThis instanceof WorkerGlobalScope) {
  const scope = globalThis as unknown as WorkerScope;
  scope.addEventListener("message", (event) => {
    void handleExportMessage(event.data).then((reply) => scope.postMessage(reply, reply.type === "error" || !reply.bytes ? [] : [reply.bytes.buffer as ArrayBuffer]));
  });
}
