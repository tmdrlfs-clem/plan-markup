import { describe, expect, it } from "vitest";

import { matchFace } from "./font-match";

describe("matchFace (Edit text)", () => {
  it("maps common PDF font names to the faces the app writes", () => {
    expect(matchFace({ name: "ABCDEF+ArialMT" })).toEqual({});
    expect(matchFace({ name: "Helvetica-Bold" })).toEqual({ bold: true });
    expect(matchFace({ name: "TimesNewRomanPS-ItalicMT" })).toEqual({ font: "serif", italic: true });
    expect(matchFace({ name: "QWERTY+Calibri,Bold" })).toEqual({ font: "carlito", bold: true });
    expect(matchFace({ name: "CourierNewPSMT" })).toEqual({ font: "mono" });
    expect(matchFace({ name: "Consolas" })).toEqual({ font: "mono" });
  });

  it("names a bundled free face by its own name (founder 2026-12-05)", () => {
    expect(matchFace({ name: "ABCDEF+Roboto-Bold" })).toEqual({ font: "roboto", bold: true });
    expect(matchFace({ name: "RobotoCondensed-Italic" })).toEqual({ font: "roboto-condensed", italic: true });
    expect(matchFace({ name: "Open Sans" })).toEqual({ font: "open-sans" });
    expect(matchFace({ name: "Inter-Regular" })).toEqual({ font: "inter" });
    expect(matchFace({ name: "Tinos-Bold" })).toEqual({ font: "tinos", bold: true });
    expect(matchFace({ name: "Cousine" })).toEqual({ font: "cousine" });
  });

  it("uses pdf.js's flags when the name says nothing", () => {
    expect(matchFace({ name: "F1", serif: true, bold: true })).toEqual({ font: "serif", bold: true });
    expect(matchFace({ name: "F2", mono: true, italic: true })).toEqual({ font: "mono", italic: true });
    // A sans name wins over a stray serif flag.
    expect(matchFace({ name: "Arial-BoldMT", serif: true })).toEqual({ bold: true });
    expect(matchFace(undefined)).toEqual({});
  });
});
