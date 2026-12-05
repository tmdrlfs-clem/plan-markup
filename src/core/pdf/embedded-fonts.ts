// Founder 2026-12-05: the bundled faces' files (public/fonts) a saved PDF
// carries. Before markups are written, prepareFonts loads the files of the
// faces they use and keeps them with the document; FormWriter then writes
// each face once per document as a TrueType font (WinAnsi, FontFile2). A face
// whose file cannot be had is written as the standard face it stands in for.

import { PDFName, PDFNumber, type PDFContext, type PDFRef } from "@cantoo/pdf-lib";

import type { PdfFace } from "./std-fonts";

/** Reads a bundled face's file by its served path; null when it cannot. */
export type FontSource = (file: string) => Promise<Uint8Array | null>;

/** The browser's (the export worker's): the file from the app's own origin; elsewhere (Node) the fetch fails and the face is not embedded. */
const fetchSource: FontSource = async (file) => {
  if (typeof fetch === "undefined") return null;
  try {
    const res = await fetch(file);
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  } catch {
    return null;
  }
};

let source: FontSource = fetchSource;

/** Sets where the faces' files come from (tests, Node); null puts back the browser's. */
export function setFontSource(s: FontSource | null): void {
  source = s ?? fetchSource;
}

const files = new Map<string, Promise<Uint8Array | null>>();
const loaded = new WeakMap<PDFContext, Map<string, Uint8Array>>();
const written = new WeakMap<PDFContext, Map<string, PDFRef>>();

/** Loads the files of `faces` (the bundled ones) and keeps them with `context`'s document. */
export async function prepareFonts(context: PDFContext, faces: Iterable<PdfFace>): Promise<void> {
  const byFile = loaded.get(context) ?? new Map<string, Uint8Array>();
  loaded.set(context, byFile);
  const wanted = [...new Set([...faces].flatMap((f) => (f.embedded ? [f.embedded.file] : [])))].filter((f) => !byFile.has(f));
  await Promise.all(
    wanted.map(async (file) => {
      let p = files.get(file);
      if (!p) {
        p = source(file).catch(() => null);
        files.set(file, p);
      }
      const bytes = await p;
      if (bytes) byFile.set(file, bytes);
      else files.delete(file);
    }),
  );
}

/** Font flags (ISO 32000 9.8.2): nonsymbolic, fixed pitch, italic. */
function flags(f: NonNullable<PdfFace["embedded"]>): number {
  return 32 | (f.fixedPitch ? 1 : 0) | (f.italicAngle !== 0 ? 64 : 0);
}

/** The font of `face` in `context`'s document, written once; null when its file was not loaded. */
export function embeddedFontRef(context: PDFContext, face: PdfFace): PDFRef | null {
  const e = face.embedded;
  if (!e) return null;
  const bytes = loaded.get(context)?.get(e.file);
  if (!bytes) return null;
  const refs = written.get(context) ?? new Map<string, PDFRef>();
  written.set(context, refs);
  const known = refs.get(face.baseFont);
  if (known) return known;
  const file = context.register(context.flateStream(bytes, { Length1: bytes.length }));
  const missing = face.widths["n".charCodeAt(0) - 32];
  const descriptor = context.register(
    context.obj({
      Type: "FontDescriptor",
      FontName: PDFName.of(face.baseFont),
      Flags: flags(e),
      FontBBox: [...e.bbox],
      ItalicAngle: e.italicAngle,
      Ascent: face.ascent,
      Descent: face.descent,
      CapHeight: e.capHeight,
      StemV: 80,
      MissingWidth: missing,
      FontFile2: file,
    }),
  );
  // WinAnsi 32–126 carry their own widths; any other character takes the "n"'s, as the layout counts it.
  const widths = Array.from({ length: 256 - 32 }, (_, i) => (i < face.widths.length ? face.widths[i] : missing));
  const ref = context.register(
    context.obj({
      Type: "Font",
      Subtype: "TrueType",
      BaseFont: PDFName.of(face.baseFont),
      FirstChar: 32,
      LastChar: 255,
      Widths: widths.map((w) => PDFNumber.of(w)),
      Encoding: "WinAnsiEncoding",
      FontDescriptor: descriptor,
    }),
  );
  refs.set(face.baseFont, ref);
  return ref;
}
