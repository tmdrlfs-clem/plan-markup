// The export engine's input model (framework-free, plain data). Geometry is in
// PDF user space of the target page (points, y up), as stored by the app.

import type { PDFRef } from "@cantoo/pdf-lib";

import type { ClipQuarter } from "../markup/clip";
import type { FontFamily } from "../pdf/std-fonts";
import type { Box, Pt } from "../pdf/content";
import type { HeadSymbol } from "../sprinkler/head-symbol";

export type { Box, Pt };

export type Rgb = [number, number, number];

/**
 * A box's four corners as it reads: top left, top right, bottom right, bottom left
 * (p0→p1 along the text's lines, p0→p3 down them). A box drawn on a sheet shown
 * rotated, or one the user turned, is not axis-aligned in user space.
 */
export type Quad = [Pt, Pt, Pt, Pt];

export type LineEndingStyle =
  | "None"
  | "OpenArrow"
  | "ClosedArrow"
  | "ROpenArrow"
  | "RClosedArrow"
  | "Butt"
  | "Slash"
  | "Square"
  | "Diamond"
  | "Circle";

/** Page calibration: user-space points → real-world units (FR36). */
export type Calibration = {
  /** Scale text shown to the user and written to /Measure /R, e.g. "1:100". */
  label: string;
  /** Real-world length unit, e.g. "m" or "mm". */
  unit: string;
  /** Real-world units per PDF point. 1:100 in metres: 0.0254 / 72 × 100. */
  unitsPerPoint: number;
  /** Decimal places shown for lengths and areas. */
  decimals: number;
};

export type Layer = { id: string; name: string; visible: boolean };

/** Device metadata carried by a device stamp (written under /PM_Device). */
export type DeviceMeta = {
  kind: string;
  model: string;
  kFactor?: number;
  temperatureC?: number;
  orientation?: string;
};

export type MarkupBase = {
  /** Stable id; written as /NM. */
  id: string;
  subject: string;
  author: string;
  /** Stroke colour; omitted = no stroke. */
  color?: Rgb;
  /** Interior colour; omitted = no fill. */
  fill?: Rgb;
  /** 0..1 constant opacity (/CA), default 1. */
  opacity?: number;
  /** Stroke width in pt, default 1. */
  width?: number;
  dash?: number[];
  layer?: string;
  /** Group id: markups sharing it form one group; the first in the list is the root. */
  group?: string;
  /** Free comment text (/Contents for non-text, non-measurement markups). */
  comment?: string;
  /** Story 8.1: a measurement's value as the app shows it (its unit and precision); overrides the computed text. */
  valueText?: string;
  /** A measurement caption's size in pt (its Caption size); absent: LABEL_SIZE. */
  labelSize?: number;
  /** How far the user moved the caption from its place (Story 4.6), in user space. */
  labelOffset?: Pt;
  /** The page's /Rotate (0, 90, 180, 270): captions are written to read upright as the page is shown. */
  pageRotate?: number;
  /** Founder 2026-12-09 (Revu's Properties): a line's, polyline's or dimension's end shapes (/LE; absent: its type's own). */
  ends?: [LineEndingStyle, LineEndingStyle];
  /** The length of a dimension's arrow heads (absent: by its line width). */
  endLength?: number;
  /** Highlight: the markup tints what is under it (/BM /Multiply). */
  multiply?: boolean;
  /** A measurement caption's colour when not the line colour. */
  labelColor?: Rgb;
  /** A measurement's or dimension's caption not drawn (its value stays its /Contents). */
  hideLabel?: boolean;
};

/** A text's face and its format bar settings (absent: Helvetica, left, plain). */
export type TextStyle = {
  fontSize: number;
  textColor: Rgb;
  font?: FontFamily;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  align?: "center" | "right";
};

export type Markup = MarkupBase &
  (
    | { type: "line"; from: Pt; to: Pt }
    | { type: "arrow"; from: Pt; to: Pt; endings: [LineEndingStyle, LineEndingStyle] }
    | { type: "polyline"; points: Pt[] }
    | { type: "polygon"; points: Pt[] }
    | { type: "rectangle"; rect: Box }
    /** `head`: a sprinkler head's symbol, a ring with a dot in it, or a cross on exposed pipe (founder 2026-12-30). */
    | { type: "ellipse"; rect: Box; head?: HeadSymbol }
    | { type: "arc"; center: Pt; radius: number; startDeg: number; sweepDeg: number }
    | { type: "cloud"; points: Pt[]; intensity: number }
    | ({
        type: "cloudPlus";
        points: Pt[];
        intensity: number;
        textRect: Box;
        /** The text box as it reads (absent: `textRect`, upright). */
        textFrame?: Quad;
        text: string;
        /** Leader from the cloud edge to the text box: 2 or 3 points, first at the cloud. */
        leader: Pt[];
      } & TextStyle)
    | ({ type: "callout"; textRect: Box; textFrame?: Quad; text: string; leader: Pt[] } & TextStyle)
    /** `cloud`: a cloud border instead of a plain one. `frame`: the box as it reads (absent: `rect`, upright). */
    | ({ type: "textBox"; rect: Box; frame?: Quad; text: string; cloud?: boolean } & TextStyle)
    /** `at`: the top left of the text, upright; `frame`: the text's box as it reads (it wins over `at`). */
    | ({ type: "typewriter"; at: Pt; frame?: Quad; text: string } & TextStyle)
    | { type: "note"; at: Pt; text: string }
    /** Insert text: a caret, its tip at `at`, and the text to insert. */
    | { type: "caret"; at: Pt; text: string }
    /** A paperclip at `at` (its centre) carrying a file: `data` is its bytes in base64. */
    | { type: "fileAttachment"; at: Pt; name: string; mime: string; data: string }
    | { type: "highlight" | "underline" | "strikeout" | "squiggly"; quads: Box[] }
    /** `multiply`: a freehand highlighter, tinting what is under it instead of covering it. */
    | { type: "pen"; strokes: Pt[][]; multiply?: boolean }
    | { type: "stamp"; rect: Box; label: string }
    /** `corners`: the picture's top left, top right, bottom right, bottom left (absent: `rect`, upright). */
    | { type: "imageStamp"; rect: Box; corners?: Quad; image: { width: number; height: number; rgb: Uint8Array; alpha?: Uint8Array } }
    /**
     * Select Area (core/markup/clip.ts): a part of a sheet as a one-page PDF, drawn onto `corners`
     * (top left, top right, bottom right, bottom left as shown). `embedded` is set by the writer.
     */
    | { type: "pdfClip"; rect: Box; corners: [Pt, Pt, Pt, Pt]; pdf: Uint8Array; embedded?: ClipEmbed }
    | { type: "flag"; rect: Box }
    | { type: "deviceStamp"; center: Pt; size: number; device: DeviceMeta }
    | { type: "hyperlink"; rect: Box; uri: string }
    | { type: "whiteout"; rect: Box }
    | { type: "dimension"; from: Pt; to: Pt; leader: number; leaderExtension: number }
    | { type: "length"; from: Pt; to: Pt }
    | { type: "polylength"; points: Pt[] }
    | { type: "perimeter"; points: Pt[] }
    /** `holes`: cut-outs, not filled (the caption's area is net of them). */
    | { type: "area"; points: Pt[]; holes?: Pt[][] }
    | { type: "dynamicFill"; points: Pt[] }
    | { type: "count"; points: Pt[] }
    | { type: "angle"; vertex: Pt; a: Pt; b: Pt }
    | { type: "radius" | "diameter"; center: Pt; radius: number; angleDeg: number }
  );

/** A clip's page embedded in the output document as a form XObject, and that page's size and /Rotate. */
export type ClipEmbed = { ref: PDFRef; width: number; height: number; rotate: ClipQuarter };

export type MarkupType = Markup["type"];

/** Types whose value depends on the calibration (they carry /Measure). */
export const CALIBRATED_TYPES: ReadonlySet<MarkupType> = new Set<MarkupType>([
  "dimension",
  "length",
  "polylength",
  "perimeter",
  "area",
  "dynamicFill",
  "radius",
  "diameter",
]);

/** Types that are measurements (shown in the takeoff) even without units. */
export const MEASUREMENT_TYPES: ReadonlySet<MarkupType> = new Set<MarkupType>([
  ...CALIBRATED_TYPES,
  "count",
  "angle",
]);

export type ExportDocument = {
  calibration: Calibration;
  layers: Layer[];
  markups: Markup[];
};
