// Save (founder 2026-11-24): File → Save writes the drawing's markups into the
// PDF it was opened from, as editable annotations, the way Revu's Save does.
// Framework-free.
//
// The write is an incremental update: the original PDF's bytes stay as they
// are at the start of the file and the annotations follow them. The catalog's
// /PlanMarkupSave notes how long the original was and its SHA-256, and holds
// the markups as JSON (by page index), with their layers and the pages'
// scales. Opening the file again in the app takes the original back (the
// first `baseLength` bytes, checked against the hash): it is the same
// drawing, so its markup set and page ids are the same, and the markups are
// editable again instead of drawn by the PDF viewer. Another program that
// changed the file afterwards (a second update, or a rewrite) makes it an
// ordinary PDF again: what it shows stays as it is.

import { PDFDict, PDFName, PDFRawStream, decodePDFRawStream, type PDFDocument } from "@cantoo/pdf-lib";
import { z } from "zod";

import { calibrationSchema, type Calibration } from "@/core/calibration/calibration";
import { layerListSchema, type Layer } from "@/core/schema/layer";
import { markupSchema, type Markup } from "@/core/schema/markup";

export const SAVE_KEY = "PlanMarkupSave";
const KEY = PDFName.of(SAVE_KEY);
const MAX_MARKUPS = 20_000;

const recordSchema = z.object({
  version: z.literal(1),
  baseLength: z.number().int().min(1),
  baseSha256: z.string().regex(/^[0-9a-f]{64}$/),
  markups: z.array(z.object({ pageIndex: z.number().int().min(0), markup: markupSchema })).max(MAX_MARKUPS),
  layers: layerListSchema,
  calibrations: z.array(z.object({ pageIndex: z.number().int().min(0), calibration: calibrationSchema })).max(10_000),
});

/** What a saved PDF carries for the app: where its original ends, and the markups by page index. */
export type SaveRecord = {
  version: 1;
  baseLength: number;
  baseSha256: string;
  markups: { pageIndex: number; markup: Markup }[];
  layers: Layer[];
  calibrations: { pageIndex: number; calibration: Calibration }[];
};

export function embedSaveRecord(doc: PDFDocument, record: SaveRecord): void {
  const context = doc.context;
  const data = context.register(context.flateStream(JSON.stringify(record)));
  doc.catalog.set(KEY, context.obj({ Version: 1, Data: data }));
}

/** The record in `doc`, or null when it has none (or it cannot be read). */
export function readSaveRecord(doc: PDFDocument): SaveRecord | null {
  const entry = doc.catalog.lookupMaybe(KEY, PDFDict);
  const stream = entry?.lookup(PDFName.of("Data"));
  if (!(stream instanceof PDFRawStream)) return null;
  try {
    const text = new TextDecoder().decode(decodePDFRawStream(stream).decode());
    const parsed = recordSchema.safeParse(JSON.parse(text));
    return parsed.success ? (parsed.data as SaveRecord) : null;
  } catch {
    return null;
  }
}

const latin1 = (bytes: Uint8Array) => {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return out;
};

/** Whether `bytes` may hold a save record (a cheap look at the file's end before parsing it). */
export function mayHoldSaveRecord(bytes: Uint8Array): boolean {
  return latin1(bytes.subarray(Math.max(0, bytes.length - 4 * 1024 * 1024))).includes(`/${SAVE_KEY}`);
}

/**
 * Whether the bytes after the original are one update only (the app's): a
 * second `startxref` means another program saved over it since.
 */
export function onlyOurUpdate(bytes: Uint8Array, baseLength: number): boolean {
  if (baseLength >= bytes.length) return false;
  const tail = latin1(bytes.subarray(baseLength));
  return (tail.match(/startxref/g) ?? []).length === 1;
}
