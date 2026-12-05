// Edit text (founder 2026-11-30): the face new text takes from the PDF text it
// replaces. A PDF names its fonts (often with a subset tag: "ABCDEF+ArialMT");
// the name and pdf.js's bold / italic / serif / monospace flags pick the
// nearest face the app writes. Exported text uses the standard faces, whose
// letter widths match the common ones: Helvetica = Arial, Times = Times New
// Roman, Courier = Courier New; Carlito (bundled) = Calibri; a bundled free
// face (founder 2026-12-05) by its own name.

import type { MarkupStyle } from "@/core/schema/markup";

/** What the PDF says about the font of a run of text (pdf.js's font object). */
export type PdfTextFace = { name?: string; bold?: boolean; italic?: boolean; serif?: boolean; mono?: boolean };

export type MatchedFace = Pick<MarkupStyle, "font" | "bold" | "italic">;

const SUBSET = /^[A-Z]{6}\+/;
const MONO = /courier|consol|mono|lucidaconsole|cousine|menlo|inconsolata/;
const CALIBRI = /calibri|carlito/;
const SERIF = /times|georgia|garamond|cambria|palatino|antiqua|minion|tinos|schoolbook|bodoni|baskerville|didot/;
const SANS = /sans|arial|helvetica|verdana|tahoma|segoe|calibri|gothic|frutiger|univers|futura|roboto|arimo|liberation/;
const BOLD = /bold|black|heavy|semibold|demi/;
/** Founder 2026-12-05: a bundled free face by its name (the condensed ones before their families). */
const BUNDLED: readonly [RegExp, NonNullable<MarkupStyle["font"]>][] = [
  [/robotocondensed/, "roboto-condensed"],
  [/barlowcondensed/, "barlow-condensed"],
  [/architectsdaughter/, "architects-daughter"],
  [/opensans/, "open-sans"],
  [/roboto/, "roboto"],
  [/lato/, "lato"],
  [/^inter|inter(regular|bold|italic|medium)/, "inter"],
  [/arimo/, "arimo"],
  [/tinos/, "tinos"],
  [/cousine/, "cousine"],
];
const ITALIC = /italic|oblique/;

/** The PDF font's name without its subset tag, lower case, without spaces, hyphens or commas. */
function plainName(name: string | undefined): string {
  return (name ?? "").replace(SUBSET, "").toLowerCase().replace(/[\s,_-]+/g, "");
}

/** The app's nearest face to the PDF's (absent fields: the app's sans, plain). */
export function matchFace(face: PdfTextFace | undefined): MatchedFace {
  if (!face) return {};
  const name = plainName(face.name);
  const out: MatchedFace = {};
  const bundled = BUNDLED.find(([re]) => re.test(name));
  if (bundled) out.font = bundled[1];
  else if (MONO.test(name) || (face.mono && !SANS.test(name) && !SERIF.test(name))) out.font = "mono";
  else if (CALIBRI.test(name)) out.font = "carlito";
  else if (SERIF.test(name) || (face.serif && !SANS.test(name))) out.font = "serif";
  if (face.bold || BOLD.test(name)) out.bold = true;
  if (face.italic || ITALIC.test(name)) out.italic = true;
  return out;
}
