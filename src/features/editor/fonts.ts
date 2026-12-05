// Story 7.5 (founder decision 3), founder 2026-12-05: the bundled free faces a
// markup's text can ask for (core/pdf/font-families.ts; SIL OFL, public/fonts,
// latin TrueType files, the same ones a saved PDF carries). A family is loaded
// on first use; until it is, text draws in the app's face and the markup layer
// is painted again once it has loaded. Each is registered under its own name
// ("PM …"), so a copy of the font installed on the computer is never used instead.

import { EMBEDDED_FONTS, isEmbeddedFont, type EmbeddedFontId } from "@/core/pdf/font-families";
import { pdfFace } from "@/core/pdf/std-fonts";
import type { Markup, MarkupStyle } from "@/core/schema/markup";
import { notifyMarkups } from "@/features/viewer";

/** The CSS family a bundled face is registered under. */
export function cssFamilyName(id: EmbeddedFontId): string {
  return `PM ${EMBEDDED_FONTS[id].name}`;
}

export const CARLITO_FAMILY = cssFamilyName("carlito");

const loads = new Map<EmbeddedFontId, Promise<void>>();

/** Loads a bundled family's faces once (a no-op where there is no FontFace, as in tests); resolves either way. */
export function loadFont(id: EmbeddedFontId): Promise<void> {
  const known = loads.get(id);
  if (known) return known;
  if (typeof FontFace === "undefined" || typeof document === "undefined" || !document.fonts) {
    const done = Promise.resolve();
    loads.set(id, done);
    return done;
  }
  const faces = EMBEDDED_FONTS[id].styled
    ? ([
        [false, false],
        [true, false],
        [false, true],
        [true, true],
      ] as const)
    : ([[false, false]] as const);
  const p = Promise.all(
    faces.map(async ([bold, italic]) => {
      const file = pdfFace(id, bold, italic).embedded!.file;
      const face = new FontFace(cssFamilyName(id), `url(${file}) format("truetype")`, { weight: bold ? "700" : "400", style: italic ? "italic" : "normal", display: "swap" });
      document.fonts.add(await face.load());
    }),
  )
    .then(() => notifyMarkups({}))
    .catch(() => undefined);
  loads.set(id, p);
  return p;
}

/** Loads Carlito (Story 7.5's name for it). */
export function loadCarlito(): Promise<void> {
  return loadFont("carlito");
}

/** The CSS font family `style`'s text draws in (`fallback`: the app's face). */
export function fontFamilyOf(style: Pick<MarkupStyle, "font">, fallback: string): string {
  // Text format bar: the standard serif and monospace faces (Times and Courier in a PDF).
  if (style.font === "serif") return `"Times New Roman", Times, serif`;
  if (style.font === "mono") return `"Courier New", Courier, monospace`;
  // Sans: Helvetica in a PDF; Arial and its metric twins on screen (Edit text matches the PDF's Arial).
  if (!isEmbeddedFont(style.font)) return `Arial, Helvetica, "Liberation Sans", Arimo, ${fallback}`;
  void loadFont(style.font);
  return `"${cssFamilyName(style.font)}", ${fallback}`;
}

/** The CSS font shorthand of `style`'s text at `px` (its face, bold and italic; a face with no bold or italic draws plain, as the PDF has it). */
export function cssFontOf(style: Pick<MarkupStyle, "font" | "bold" | "italic">, px: number, fallback: string): string {
  const styled = !isEmbeddedFont(style.font) || EMBEDDED_FONTS[style.font].styled;
  return `${styled && style.italic ? "italic " : ""}${styled && style.bold ? "bold " : ""}${px}px ${fontFamilyOf(style, fallback)}`;
}

/** Resolves once the faces `markups` ask for are loaded (painters outside the layer: a tool's preview). */
export function loadMarkupFonts(markups: readonly Pick<Markup, "style">[]): Promise<void> {
  const ids = new Set(markups.flatMap((m) => (isEmbeddedFont(m.style.font) ? [m.style.font] : [])));
  return Promise.all([...ids].map(loadFont)).then(() => undefined);
}
