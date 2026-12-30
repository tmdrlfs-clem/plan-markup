// Export entry point (framework-free): base PDF bytes + markups → PDF bytes.
//   native           - editable annotations with appearance streams
//   appearance-only  - /Stamp annotations that carry only /AP
//   flattened        - native annotations drawn into the page content, then removed

import { PDFDocument, PDFRawStream, PDFStream, type PDFRef } from "@cantoo/pdf-lib";

import { quarter } from "../markup/clip";
import { prepareFonts } from "../pdf/embedded-fonts";
import { changeColour, type ColourChange, type ColourResult } from "../pdf/grey";
import { pdfFace } from "../pdf/std-fonts";

import { addLayers, writeAnnotations } from "./annotations";
import type { ExportJob } from "./from-app";
import { flattenPage, type FlattenResult } from "./flatten";
import { embedFlattenRecord, removeFlatten, type AddedStreams, type FlattenRecord } from "./flatten-record";
import type { ExportDocument } from "./model";
import { addNotice } from "./notice";
import { embedSaveRecord, type SaveRecord } from "./save-record";

export type ExportKind = "native" | "appearance-only" | "flattened";

export type ExportPdfOptions = {
  kind: ExportKind;
  /** Adds the Revu-observed measurement keys (native/flattened). */
  revuKeys?: boolean;
  date: Date;
  pageIndex?: number;
};

export type ExportPdfResult = { bytes: Uint8Array; annotations: number; flatten?: FlattenResult };

export async function exportPdf(base: Uint8Array, model: ExportDocument, options: ExportPdfOptions): Promise<ExportPdfResult> {
  const doc = await PDFDocument.load(base, { updateMetadata: false });
  const pageIndex = options.pageIndex ?? 0;
  await prepareFonts(doc.context, facesOf(model.markups));
  const written = writeAnnotations(doc, { ...model, markups: await withClips(doc, model.markups) }, {
    mode: options.kind === "appearance-only" ? "appearance-only" : "native",
    revuKeys: options.revuKeys,
    date: options.date,
    pageIndex,
  });
  const flatten = options.kind === "flattened" ? flattenPage(doc, pageIndex) : undefined;
  const bytes = await doc.save({ useObjectStreams: false, updateFieldAppearances: false });
  return { bytes, annotations: written.refs.length, flatten };
}

/** `annotations` left editable; `flattened` drawn into the pages. */
export type ExportJobResult = { bytes: Uint8Array; annotations: number; flattened: number; pages: number };

/**
 * Story 8.1 (FR60): writes an export job (core/export/from-app.ts) onto the base PDF: each page's
 * markups as native annotations, the layers shared by all pages, then each page's covers
 * (white-out, eraser) flattened into it (A5). Story 8.2 (FR58, FR61): with `flatten`, every markup
 * written is drawn into its page instead (on its layer), none left as an annotation. The base's
 * own annotations are left as they are either way.
 */
export async function exportJobPdf(
  base: Uint8Array,
  job: ExportJob,
  date: Date,
  options: { flatten?: boolean; notice?: boolean; record?: FlattenRecord; save?: SaveRecord } = {},
): Promise<ExportJobResult> {
  // Save (save-record.ts): an incremental update, the original's bytes kept as they are.
  const save = options.flatten ? undefined : options.save;
  const doc = await PDFDocument.load(base, { updateMetadata: false, forIncrementalUpdate: save !== undefined });
  const before = save ? fingerprint(doc) : null;
  const ocgs = addLayers(doc, job.layers);
  let annotations = 0;
  let flattened = 0;
  let pages = 0;
  // Flatten in place: what the flatten adds is recorded, so Unflatten can take it out again.
  const record = options.flatten ? options.record : undefined;
  const added: AddedStreams[] = [];
  await prepareFonts(doc.context, job.pages.flatMap((p) => facesOf(p.model.markups)));
  for (const page of job.pages) {
    if (page.pageIndex < 0 || page.pageIndex >= doc.getPageCount() || page.model.markups.length === 0) continue;
    const written = writeAnnotations(doc, { ...page.model, markups: await withClips(doc, page.model.markups) }, { mode: "native", date, pageIndex: page.pageIndex, ocgs });
    annotations += written.refs.length;
    pages++;
    const covers = new Set(page.flatten);
    const refs = new Set(options.flatten ? written.refs : written.refs.filter((_, i) => covers.has(written.specs[i].markupId)));
    if (refs.size > 0) {
      const streams: PDFRef[] = [];
      flattenPage(doc, page.pageIndex, refs, record ? streams : undefined);
      if (streams.length > 0) added.push({ pageIndex: page.pageIndex, refs: streams });
      annotations -= refs.size;
      flattened += refs.size;
    }
  }
  // Story 9.12 (FR78): the advisory notice on every exported page, drawn in.
  if (options.notice) await addNotice(doc, job.pages.map((p) => p.pageIndex));
  if (record) embedFlattenRecord(doc, record, added);
  if (save) {
    embedSaveRecord(doc, save);
    // Every original object the write changed goes into the update (pdf-lib tracks most; this is the net).
    const snapshot = doc.context.snapshot;
    for (const [ref, text] of fingerprint(doc)) if (before!.get(ref) !== text) snapshot?.markRefForSave(ref);
  }
  const bytes = await doc.save({ useObjectStreams: false, updateFieldAppearances: false });
  return { bytes, annotations, flattened, pages };
}

/** Remove colour, or bring it back (core/pdf/grey.ts); null when there is nothing to change. */
export async function changeColourPdf(base: Uint8Array, change: ColourChange): Promise<{ bytes: Uint8Array; done: ColourResult } | null> {
  const doc = await PDFDocument.load(base, { updateMetadata: false });
  const done = changeColour(doc, change);
  if (!done) return null;
  return { bytes: await doc.save({ useObjectStreams: false, updateFieldAppearances: false }), done };
}

/** Unflatten: `base` without what a flatten in place added, and that flatten's record; null when it has none. */
export async function unflattenPdf(base: Uint8Array): Promise<{ bytes: Uint8Array; record: FlattenRecord } | null> {
  const doc = await PDFDocument.load(base, { updateMetadata: false });
  const record = removeFlatten(doc);
  if (!record) return null;
  const bytes = await doc.save({ useObjectStreams: false, updateFieldAppearances: false });
  return { bytes, record };
}

/**
 * Select Area: `markups` with each clip's page embedded in `doc` as a form XObject (on a copy of
 * the markup, for its appearance; the input is left as it is). A clip that cannot be read is left
 * out of the export rather than failing it.
 */
/** The faces the markups' text is set in (founder 2026-12-05: a bundled one goes into the PDF). */
function facesOf(markups: ExportDocument["markups"]) {
  return markups.flatMap((m) => ("font" in m && m.font ? [pdfFace(m.font, m.bold, m.italic)] : []));
}

export async function withClips(doc: PDFDocument, markups: ExportDocument["markups"]): Promise<ExportDocument["markups"]> {
  if (!markups.some((m) => m.type === "pdfClip")) return markups;
  const out: ExportDocument["markups"] = [];
  for (const m of markups) {
    if (m.type !== "pdfClip") {
      out.push(m);
      continue;
    }
    try {
      const clip = await PDFDocument.load(m.pdf, { updateMetadata: false, ignoreEncryption: true });
      const page = clip.getPage(0);
      const { width, height } = page.getSize();
      const [embedded] = await doc.embedPdf(clip, [0]);
      await embedded!.embed();
      out.push({ ...m, embedded: { ref: embedded!.ref, width, height, rotate: quarter(page.getRotation().angle) } });
    } catch {
      // Unreadable: left out.
    }
  }
  return out;
}

/** Each indirect object's text, streams aside (the write adds streams, it never changes one). */
function fingerprint(doc: PDFDocument): Map<PDFRef, string> {
  const out = new Map<PDFRef, string>();
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFStream || obj instanceof PDFRawStream) continue;
    out.set(ref, obj.toString());
  }
  return out;
}
