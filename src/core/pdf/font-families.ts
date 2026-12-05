// Founder 2026-12-05: the free (SIL OFL) faces bundled with the app, beside
// the PDF standard faces (sans = Helvetica, serif = Times, mono = Courier).
// Each one is drawn on screen from public/fonts and embedded in a saved PDF
// (TrueType, WinAnsi), so the saved text looks as it does on screen.
// Their widths: font-metrics.ts (scripts/gen-font-metrics.mjs).

export const EMBEDDED_FONT_IDS = [
  "carlito",
  "roboto",
  "open-sans",
  "lato",
  "inter",
  "arimo",
  "roboto-condensed",
  "barlow-condensed",
  "architects-daughter",
  "tinos",
  "cousine",
] as const;

export type EmbeddedFontId = (typeof EMBEDDED_FONT_IDS)[number];

/** A face's name, its menu label and whether it has bold and italic faces (else they are its regular). */
export const EMBEDDED_FONTS: Record<EmbeddedFontId, { name: string; label: string; styled: boolean }> = {
  carlito: { name: "Carlito", label: "Carlito (Calibri)", styled: true },
  roboto: { name: "Roboto", label: "Roboto", styled: true },
  "open-sans": { name: "Open Sans", label: "Open Sans", styled: true },
  lato: { name: "Lato", label: "Lato", styled: true },
  inter: { name: "Inter", label: "Inter", styled: true },
  arimo: { name: "Arimo", label: "Arimo (Arial)", styled: true },
  "roboto-condensed": { name: "Roboto Condensed", label: "Roboto Condensed", styled: true },
  "barlow-condensed": { name: "Barlow Condensed", label: "Barlow Condensed", styled: true },
  "architects-daughter": { name: "Architects Daughter", label: "Architects Daughter (hand)", styled: false },
  tinos: { name: "Tinos", label: "Tinos (Times)", styled: true },
  cousine: { name: "Cousine", label: "Cousine (Courier)", styled: true },
};

export function isEmbeddedFont(font: string | undefined): font is EmbeddedFontId {
  return font !== undefined && (EMBEDDED_FONT_IDS as readonly string[]).includes(font);
}
