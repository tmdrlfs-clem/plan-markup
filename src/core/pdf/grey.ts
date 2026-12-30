// Remove colour (founder 2026-12-30): the drawing in black and grey, with
// whatever has been flattened into it, and back. Framework-free.
//
// Nothing of the page is rewritten: its content is followed by one more paint,
// white over the whole page in the /Color blend mode, which keeps each point's
// lightness and takes its hue and saturation from the white, so none. Lines stay
// lines, text stays text, and pictures and patterns go grey too. The paint is a
// shading (`sh`), not a rectangle: snapping, Capture and the test for a scanned
// page read the page's paths, and find none more.
//
// Annotations another program left in the PDF (a Revu file that was never
// flattened) are part of the drawing here, and a PDF viewer draws them over the
// page: they are drawn into it first, and their list is kept.
//
// Each page notes what was done under /PlanMarkupGrey, so the colour can be
// brought back, also after the PDF was saved and opened again, or its pages
// moved to another PDF. The user's own markups are drawn over the page by the
// app: they keep their colours until flattened.

import { PDFArray, PDFDict, PDFName, PDFRef, type PDFDocument, type PDFObject, type PDFPage } from "@cantoo/pdf-lib";

import { flattenPage } from "../export/flatten";

/** A page's note: /Added its new streams, the paint last; /State and /Shading the paint's names; /XObjects and /Annots for its annotations. */
const KEY = PDFName.of("PlanMarkupGrey");
const ADDED = PDFName.of("Added");
const STATE = PDFName.of("State");
const SHADING = PDFName.of("Shading");
const XOBJECTS = PDFName.of("XObjects");
const FLATTENED = PDFName.of("PlanMarkupFlatten");
const CONTENTS = PDFName.of("Contents");
const ANNOTS = PDFName.of("Annots");

/** `toggle`: brings the colour back when there is none left to remove. */
export type ColourChange = "remove" | "restore" | "toggle";
export type ColourResult = "removed" | "restored";

const refsOf = (value: unknown): PDFRef[] => (value instanceof PDFArray ? value.asArray().filter((r): r is PDFRef => r instanceof PDFRef) : []);
const noteOf = (page: PDFPage): PDFDict | undefined => page.node.lookupMaybe(KEY, PDFDict);
const contentsOf = (page: PDFPage): PDFRef[] => {
  const contents = page.node.get(CONTENTS);
  return contents instanceof PDFRef && !(page.doc.context.lookup(contents) instanceof PDFArray) ? [contents] : refsOf(page.node.lookup(CONTENTS));
};

/** The page's annotations that are drawn: not links and form fields, and not those without an appearance. */
function drawnAnnotations(page: PDFPage): { index: number; entry: PDFObject }[] {
  const annots = page.node.Annots();
  const out: { index: number; entry: PDFObject }[] = [];
  for (let i = 0; i < (annots?.size() ?? 0); i++) {
    const annot = annots!.lookup(i);
    if (!(annot instanceof PDFDict) || !annot.lookupMaybe(PDFName.of("AP"), PDFDict)?.has(PDFName.of("N"))) continue;
    const subtype = annot.lookupMaybe(PDFName.of("Subtype"), PDFName)?.asString();
    if (subtype !== "/Link" && subtype !== "/Widget" && subtype !== "/Popup") out.push({ index: i, entry: annots!.get(i) });
  }
  return out;
}

/** The streams the last flatten in place drew markups with (flatten-record.ts). */
function flattenedStreams(doc: PDFDocument): Set<string> {
  const pages = doc.catalog.lookupMaybe(FLATTENED, PDFDict)?.lookupMaybe(PDFName.of("Pages"), PDFArray);
  const out = new Set<string>();
  for (let i = 0; i < (pages?.size() ?? 0); i++) {
    const item = pages!.lookup(i);
    // The last of the three it adds to a page: the others only wrap the page's own content.
    const drawn = item instanceof PDFArray ? refsOf(item.lookup(1)).at(-1) : undefined;
    if (drawn) out.add(drawn.toString());
  }
  return out;
}

/** Whether nothing on `page` has colour left: it is grey, and nothing was flattened over it since. */
function isGrey(page: PDFPage, flattened: ReadonlySet<string>): boolean {
  if (drawnAnnotations(page).length > 0) return false;
  const contents = contentsOf(page);
  if (contents.length === 0) return true;
  const last = refsOf(noteOf(page)?.lookup(ADDED)).at(-1);
  const at = last ? contents.findIndex((r) => r.toString() === last.toString()) : -1;
  return at >= 0 && !contents.slice(at + 1).some((r) => flattened.has(r.toString()));
}

function restore(page: PDFPage): boolean {
  const note = noteOf(page);
  if (!note) return false;
  const context = page.doc.context;
  const added = refsOf(note.lookup(ADDED));
  const keys = new Set(added.map((r) => r.toString()));
  page.node.set(CONTENTS, context.obj(contentsOf(page).filter((r) => !keys.has(r.toString()))));
  for (const ref of added) context.delete(ref);
  // Its annotations again, and any it got since.
  const annots = note.lookupMaybe(ANNOTS, PDFArray)?.asArray();
  if (annots) {
    const before = new Set(annots.map((a) => a.toString()));
    page.node.set(ANNOTS, context.obj([...annots, ...(page.node.Annots()?.asArray() ?? []).filter((a) => !before.has(a.toString()))]));
  }
  const xobjects = page.node.Resources()?.lookupMaybe(PDFName.of("XObject"), PDFDict);
  for (const name of note.lookupMaybe(XOBJECTS, PDFArray)?.asArray() ?? []) if (name instanceof PDFName) xobjects?.delete(name);
  page.node.delete(KEY);
  return true;
}

/** Draws the page's annotations into it; what `restore` needs to have them back. */
function drawAnnotations(page: PDFPage): { annots: PDFObject[]; xobjects: PDFName[] } | null {
  const drawn = drawnAnnotations(page);
  if (drawn.length === 0) return null;
  const context = page.doc.context;
  const annots = page.node.Annots()!.asArray().slice();
  // An annotation written straight into the list gets a reference, to be told from the others.
  for (const { index, entry } of drawn) if (!(entry instanceof PDFRef)) annots[index] = context.register(entry);
  page.node.set(ANNOTS, context.obj(annots));
  const names = () => page.node.Resources()?.lookupMaybe(PDFName.of("XObject"), PDFDict)?.keys() ?? [];
  const before = new Set(names().map((n) => n.asString()));
  flattenPage(page.doc, page.doc.getPages().indexOf(page), new Set(drawn.map((d) => annots[d.index] as PDFRef)));
  return { annots, xobjects: names().filter((n) => !before.has(n.asString())) };
}

function remove(page: PDFPage, paint: { gs: PDFRef; shading: PDFRef }): void {
  restore(page);
  const own = new Set(contentsOf(page).map((r) => r.toString()));
  const annotations = drawAnnotations(page);
  const context = page.doc.context;
  const { Resources } = page.node.normalizedEntries();
  // Its own name for each: a page's resources may be shared with other pages, which have them then too.
  const name = (kind: string, prefix: string, ref: PDFRef): PDFName => {
    let dict = Resources.lookupMaybe(PDFName.of(kind), PDFDict);
    if (!dict) {
      dict = context.obj({}) as PDFDict;
      Resources.set(PDFName.of(kind), dict);
    }
    for (let i = 0; ; i++) {
      const key = PDFName.of(`${prefix}${i || ""}`);
      const there = dict.get(key);
      if (there && there !== ref) continue;
      dict.set(key, ref);
      return key;
    }
  };
  const gs = name("ExtGState", "PmGrey", paint.gs);
  const shading = name("Shading", "PmWhite", paint.shading);
  const start = context.register(context.flateStream("q\n"));
  const end = context.register(context.flateStream("\nQ\n"));
  page.node.wrapContentStreams(start, end);
  const drawn = context.register(context.flateStream(`q\n${gs.asString()} gs\n${shading.asString()} sh\nQ\n`));
  page.node.addContentStream(drawn);
  const note = context.obj({}) as PDFDict;
  // All that is new, `drawn` last: pdf-lib puts a wrap of its own round a page it opens.
  note.set(ADDED, context.obj(contentsOf(page).filter((r) => !own.has(r.toString()))));
  note.set(STATE, gs);
  note.set(SHADING, shading);
  if (annotations) {
    note.set(ANNOTS, context.obj(annotations.annots));
    note.set(XOBJECTS, context.obj(annotations.xobjects));
  }
  page.node.set(KEY, note);
}

/** Brings every page's colour back, and takes out what the pages' resources got for the paint (pages may share them, so all at once). */
function restoreAll(pages: readonly PDFPage[]): boolean {
  const named = pages.map((page) => ({ page, names: [["ExtGState", noteOf(page)?.get(STATE)], ["Shading", noteOf(page)?.get(SHADING)]] as const }));
  const changed = pages.map(restore).some(Boolean);
  for (const { page, names } of named)
    for (const [kind, name] of names) {
      if (!(name instanceof PDFName)) continue;
      const resources = page.node.Resources();
      const dict = resources?.lookupMaybe(PDFName.of(kind), PDFDict);
      const paint = dict?.get(name);
      if (!resources || !dict || !paint) continue;
      dict.delete(name);
      // (pdf-lib counts on a page it has opened to have its ExtGState.)
      if (kind === "Shading" && dict.keys().length === 0) resources.delete(PDFName.of(kind));
      if (paint instanceof PDFRef) page.doc.context.delete(paint);
    }
  return changed;
}

/** Changes every page of `doc`; what was done, or null when there was nothing to do. */
export function changeColour(doc: PDFDocument, change: ColourChange): ColourResult | null {
  const pages = doc.getPages();
  const flattened = flattenedStreams(doc);
  const coloured = pages.filter((p) => !isGrey(p, flattened));
  if (change === "restore" || (change === "toggle" && coloured.length === 0)) return restoreAll(pages) ? "restored" : null;
  if (coloured.length === 0) return null;
  const context = doc.context;
  const paint = {
    gs: context.register(context.obj({ Type: "ExtGState", BM: "Color", ca: 1, CA: 1, SMask: "None" })),
    shading: context.register(
      context.obj({ ShadingType: 2, ColorSpace: "DeviceGray", Coords: [0, 0, 1, 0], Extend: [true, true], Function: { FunctionType: 2, Domain: [0, 1], C0: [1], C1: [1], N: 1 } }),
    ),
  };
  for (const page of coloured) remove(page, paint);
  return "removed";
}
