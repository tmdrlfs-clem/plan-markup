// Story 5.10: the properties a markup has (FR34) and how a change or a copied
// format applies to it. The Properties panel shows the fields every selected
// markup has; a change applies only to the markups it fits (pure; the editor
// makes it one undo step).

import { isLink } from "./link";
import { MAX_COMMENT_LENGTH, MAX_LABEL_LENGTH, isMeasureMarkup, isTextMarkup, legendMetaSchema, type LineEnding, type MarkupStatus, revisionMetaSchema, type LegendMeta, type Markup, type MarkupStyle, type MarkupType, type RevisionMeta } from "@/core/schema/markup";

export type PropertyField =
  | "status"
  | "color"
  | "width"
  | "lineStyle"
  | "border"
  | "fill"
  | "opacity"
  | "fontSize"
  | "text"
  | "subject"
  | "revision"
  | "legend"
  | "link"
  | "attachment"
  // Founder 2026-12-09 (Revu's Properties): label, comment, line ends, text colour and face, highlight, caption.
  | "label"
  | "comment"
  | "ends"
  | "textColor"
  | "textFormat"
  | "highlight"
  | "caption";

/** The panel's order. */
export const PROPERTY_FIELDS: readonly PropertyField[] = ["subject", "label", "status", "comment", "revision", "legend", "link", "attachment", "color", "fill", "width", "lineStyle", "ends", "border", "opacity", "highlight", "caption", "fontSize", "textColor", "textFormat", "text"];

/** Revu's line end shapes, in the panel's order. */
export const LINE_ENDING_LABELS: Record<LineEnding, string> = {
  None: "None",
  ClosedArrow: "Arrow",
  OpenArrow: "Open arrow",
  Circle: "Circle",
  Square: "Square",
  Diamond: "Diamond",
  Slash: "Slash",
  Butt: "Bar",
};

/** Types whose two ends can take a shape: a line, an arrow, a polyline and a dimension. */
const WITH_ENDS: ReadonlySet<MarkupType> = new Set<MarkupType>(["line", "arrow", "polyline", "dimension"]);

/** A line's start and end shapes as drawn: its own, else its type's (an arrow's head, a dimension's two arrows). */
export function endsOf(m: Markup): [LineEnding, LineEnding] {
  const own: [LineEnding, LineEnding] = m.type === "arrow" ? ["None", "ClosedArrow"] : m.type === "dimension" ? ["ClosedArrow", "ClosedArrow"] : ["None", "None"];
  return [m.style.lineStart ?? own[0], m.style.lineEnd ?? own[1]];
}

/** A line's style: solid, or a dash pattern drawn in multiples of its width. */
export type LineStyle = "solid" | "dashed" | "dotted" | "dashdot";
/** The line styles offered, in the panel's order. */
export const LINE_STYLES: ReadonlyArray<{ value: LineStyle; label: string }> = [
  { value: "solid", label: "Solid" },
  { value: "dashed", label: "Dashed" },
  { value: "dotted", label: "Dotted" },
  { value: "dashdot", label: "Dash dot" },
];
/** Each dashed style's pattern in line widths (on, off, …). */
const DASH_UNITS: Record<Exclude<LineStyle, "solid">, number[]> = { dashed: [4, 2], dotted: [1, 1.5], dashdot: [5, 2, 1, 2] };
/** A dash pattern is never shorter than at a 1 pt line (a hairline's dashes stay visible). */
const MIN_DASH_WIDTH = 1;
/** The longest dash or gap the schema keeps. */
const MAX_DASH = 144;

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** The dash pattern of `style` at a `width` pt line; undefined for solid. */
export function dashFor(style: LineStyle, width: number): number[] | undefined {
  if (style === "solid") return undefined;
  const k = Math.max(MIN_DASH_WIDTH, width);
  return DASH_UNITS[style].map((u) => Math.min(MAX_DASH, round3(u * k)));
}

/** The line style a dash pattern is (at `width`), or "custom" for one that is not ours (a Revu import). */
export function lineStyleOf(dash: readonly number[] | undefined, width: number): LineStyle | "custom" {
  if (!dash || dash.length === 0) return "solid";
  for (const s of ["dashed", "dotted", "dashdot"] as const) {
    const d = dashFor(s, width)!;
    if (d.length === dash.length && d.every((v, i) => Math.abs(v - dash[i]) < 1e-3)) return s;
  }
  return "custom";
}

/** Types with no line style: strokes drawn by hand, covers, pictures, and the ones with no line. */
const NO_LINE_STYLE: ReadonlySet<MarkupType> = new Set<MarkupType>(["pen", "highlight", "eraser", "whiteout", "image", "typewriter", "note", "caret", "attachment", "link", "count", "underline", "strikethrough", "texthighlight", "squiggly"]);

/** The default subject: the type's name. */
export const SUBJECT_NAMES: Record<MarkupType, string> = {
  length: "Length",
  polylength: "Polylength",
  area: "Area",
  count: "Count",
  angle: "Angle",
  radius: "Radius",
  diameter: "Diameter",
  line: "Line",
  arrow: "Arrow",
  polyline: "Polyline",
  polygon: "Polygon",
  arc: "Arc",
  rectangle: "Rectangle",
  ellipse: "Ellipse",
  cloud: "Cloud",
  text: "Text box",
  typewriter: "Typewriter",
  note: "Note",
  callout: "Callout",
  cloudplus: "Cloud+",
  pen: "Pen",
  highlight: "Highlight",
  image: "Image",
  dimension: "Dimension",
  underline: "Underline",
  texthighlight: "Text highlight",
  squiggly: "Squiggly",
  caret: "Insert text",
  link: "Link",
  attachment: "Attachment",
  strikethrough: "Strikethrough",
  whiteout: "White-out",
  eraser: "Eraser",
  revision: "Revision stamp",
  legend: "Legend",
  zone: "Zone",
};

/** Closed shapes and the text boxes drawn around text: a fill fills them under their stroke. */
const FILLED: ReadonlySet<MarkupType> = new Set<MarkupType>(["polygon", "rectangle", "ellipse", "cloud", "text", "callout", "cloudplus", "revision", "legend", "area"]);

/** The fields `m` has: an image has only its opacity (and a subject); a typewriter has no frame to give a width. */
export function fieldsOf(m: Markup): ReadonlySet<PropertyField> {
  const fields = new Set(ownFieldsOf(m));
  // Founder 2026-12-09: every markup has a label and a comment (Revu's General).
  fields.add("label");
  fields.add("comment");
  if (fields.has("opacity") && m.type !== "highlight") fields.add("highlight");
  if (WITH_ENDS.has(m.type)) fields.add("ends");
  if (isMeasureMarkup(m) || m.type === "dimension") fields.add("caption");
  if (hasTextFormat(m) || isMeasureMarkup(m) || m.type === "dimension") fields.add("textColor");
  if (hasTextFormat(m)) fields.add("textFormat");
  return fields;
}

function ownFieldsOf(m: Markup): ReadonlySet<PropertyField> {
  // Story 5.11 (D3): a cover stays opaque white; an eraser's brush width can change.
  if (m.type === "whiteout") return new Set<PropertyField>(["subject", "status"]);
  if (m.type === "eraser") return new Set<PropertyField>(["subject", "status", "width"]);
  // A link: its address (its box is only a hint on screen).
  if (m.type === "link") return new Set<PropertyField>(["subject", "status", "link"]);
  // A file attachment: its file (name, size, Save file) and its paperclip's colour.
  if (m.type === "attachment") return new Set<PropertyField>(["subject", "status", "attachment", "color", "opacity"]);
  const fields = new Set<PropertyField>(["subject", "status", "opacity"]);
  if (m.type === "image") return fields;
  fields.add("color");
  if (m.type !== "typewriter") fields.add("width");
  if (fields.has("width") && !NO_LINE_STYLE.has(m.type)) fields.add("lineStyle");
  // A text box's border: plain or a cloud.
  if (m.type === "text") fields.add("border");
  if (FILLED.has(m.type)) fields.add("fill");
  if (isTextMarkup(m) || isMeasureMarkup(m) || m.type === "dimension" || m.type === "revision") fields.add("fontSize");
  // Story 7.7: a revision stamp's revision, description, author and date.
  if (m.type === "revision") fields.add("revision");
  // Story 7.8: a legend's title and scope (its text is sized to its box, so no font size).
  if (m.type === "legend") fields.add("legend");
  if (isTextMarkup(m) || m.type === "caret" || (m.type === "strikethrough" && m.replacement !== undefined)) fields.add("text");
  return fields;
}

/** The fields all of `markups` have, in the panel's order; text only for one markup. */
export function sharedFields(markups: readonly Markup[]): PropertyField[] {
  if (markups.length === 0) return [];
  const each = markups.map(fieldsOf);
  return PROPERTY_FIELDS.filter((f) => ((f !== "text" && f !== "revision" && f !== "legend" && f !== "link" && f !== "attachment") || markups.length === 1) && each.every((s) => s.has(f)));
}

/** What a size field is called: "Font size" for text, "Caption size" for measurements and dimensions, "Text size" for both. */
export function sizeLabel(markups: readonly Markup[]): string {
  const isText = (m: Markup) => isTextMarkup(m) || m.type === "revision";
  const text = markups.some(isText);
  const caption = markups.some((m) => !isText(m));
  return text && caption ? "Text size" : text ? "Font size" : "Caption size";
}

/** The value all of `markups` share, or `mixed` when they differ. */
export function sharedValue<T>(markups: readonly Markup[], get: (m: Markup) => T, mixed: T): T {
  if (markups.length === 0) return mixed;
  const first = get(markups[0]);
  return markups.every((m) => get(m) === first) ? first : mixed;
}

/** A markup's subject: its own, else its type's name. */
export function subjectOf(m: Markup): string {
  return m.subject ?? SUBJECT_NAMES[m.type];
}

/** A change from the panel: style fields (fill null: none), the subject (empty: the type's name), the text. */
export type PropertyChange = Partial<Omit<MarkupStyle, "fill" | "font" | "align" | "dash" | "textColor" | "lineStart" | "lineEnd">> & {
  /** null: the type's own shape. */
  lineStart?: LineEnding | null;
  lineEnd?: LineEnding | null;
  /** null: the line colour. */
  textColor?: string | null;
  /** Empty: none. */
  label?: string;
  comment?: string;
  /** A line style (its dash drawn at the markup's width), or a dash pattern as is (the format painter's); null or "solid": solid. */
  lineStyle?: LineStyle;
  dash?: number[] | null;
  /** A link's address (kept only when it is a web or mail link). */
  uri?: string;
  fill?: string | null;
  /** null: the app's own face. */
  font?: MarkupStyle["font"] | null;
  /** null: left. */
  align?: MarkupStyle["align"] | null;
  /** null: no status. */
  status?: MarkupStatus | null;
  subject?: string; text?: string; revision?: Partial<RevisionMeta>; legend?: Partial<LegendMeta> };

/** `m` with the change's fields it has (the others are left alone); the same object when nothing changes. */
export function withChange(m: Markup, change: PropertyChange): Markup {
  const fields = fieldsOf(m);
  const style: MarkupStyle = { ...m.style };
  if (change.color !== undefined && fields.has("color")) style.color = change.color;
  if (change.width !== undefined && fields.has("width") && change.width !== style.width) {
    // A line style keeps its look: its dashes scale with the line.
    const was = lineStyleOf(style.dash, style.width);
    if (was !== "solid" && was !== "custom") style.dash = dashFor(was, change.width);
    style.width = change.width;
  }
  if (fields.has("lineStyle")) {
    if (change.lineStyle !== undefined) setOr(style, "dash", dashFor(change.lineStyle, style.width));
    else if (change.dash !== undefined) setOr(style, "dash", change.dash && change.dash.length > 0 ? change.dash.map((d) => Math.min(MAX_DASH, Math.max(0, d))).slice(0, 8) : undefined);
  }
  if (change.cloud !== undefined && fields.has("border")) setOr(style, "cloud", change.cloud || undefined);
  if (fields.has("ends")) {
    // A shape the same as the type's own is not kept (an arrow keeps its head as drawn).
    const own = endsOf({ ...m, style: { ...m.style, lineStart: undefined, lineEnd: undefined } } as Markup);
    if (change.lineStart !== undefined) setOr(style, "lineStart", change.lineStart === null || change.lineStart === own[0] ? undefined : change.lineStart);
    if (change.lineEnd !== undefined) setOr(style, "lineEnd", change.lineEnd === null || change.lineEnd === own[1] ? undefined : change.lineEnd);
  }
  if (change.textColor !== undefined && fields.has("textColor")) setOr(style, "textColor", change.textColor === null || change.textColor === style.color ? undefined : change.textColor);
  if (change.highlight !== undefined && fields.has("highlight")) setOr(style, "highlight", change.highlight || undefined);
  if (change.hideCaption !== undefined && fields.has("caption")) setOr(style, "hideCaption", change.hideCaption || undefined);
  if (change.fontSize !== undefined && fields.has("fontSize")) style.fontSize = change.fontSize;
  if (change.opacity !== undefined) {
    if (change.opacity >= 1) delete style.opacity;
    else style.opacity = change.opacity;
  }
  // Text format bar: the face and format of a markup with text (a note's text is in its popup: none).
  if (hasTextFormat(m)) {
    if (change.font !== undefined) setOr(style, "font", change.font ?? undefined);
    for (const k of ["bold", "italic", "underline", "strike"] as const) if (change[k] !== undefined) setOr(style, k, change[k] || undefined);
    if (change.align !== undefined) setOr(style, "align", change.align ?? undefined);
  }
  if (change.fill !== undefined && fields.has("fill")) {
    if (change.fill === null) delete style.fill;
    else style.fill = change.fill;
  }
  let next: Markup = sameStyle(style, m.style) ? m : { ...m, style };
  if (change.subject !== undefined) {
    const subject = change.subject.trim();
    const own = subject === "" || subject === SUBJECT_NAMES[m.type] ? undefined : subject;
    if (own !== m.subject) {
      next = { ...next };
      if (own === undefined) delete next.subject;
      else next.subject = own;
    }
  }
  for (const key of ["label", "comment"] as const) {
    const v = change[key];
    if (v === undefined) continue;
    const own = v.trim() === "" ? undefined : key === "label" ? v.trim().slice(0, MAX_LABEL_LENGTH) : v.slice(0, MAX_COMMENT_LENGTH);
    if (own !== next[key]) {
      next = { ...next };
      if (own === undefined) delete next[key];
      else next[key] = own;
    }
  }
  if (change.status !== undefined && fields.has("status") && (change.status ?? undefined) !== next.status) {
    next = { ...next };
    if (change.status === null) delete next.status;
    else next.status = change.status;
  }
  if (change.text !== undefined && isTextMarkup(next) && next.text !== change.text) next = { ...next, text: change.text };
  // Insert text's text; Replace text's replacement (the struck text stays what the PDF says).
  if (change.uri !== undefined && next.type === "link" && next.uri !== change.uri && isLink(change.uri)) next = { ...next, uri: change.uri };
  if (change.text !== undefined && next.type === "caret" && next.text !== change.text) next = { ...next, text: change.text };
  if (change.text !== undefined && next.type === "strikethrough" && next.replacement !== undefined && next.replacement !== change.text) next = { ...next, replacement: change.text };
  // Story 7.7: a stamp's fields, kept only when they still make a valid stamp.
  if (change.revision !== undefined && next.type === "revision") {
    const parsed = revisionMetaSchema.safeParse({ ...next.revision, ...change.revision });
    const r = parsed.success ? parsed.data : null;
    const was = next.revision;
    if (r && (r.rev !== was.rev || r.description !== was.description || r.author !== was.author || r.date !== was.date)) next = { ...next, revision: r };
  }
  // Story 7.8: a legend's title and scope, kept only when valid.
  if (change.legend !== undefined && next.type === "legend") {
    const parsed = legendMetaSchema.safeParse({ ...next.legend, ...change.legend });
    const l = parsed.success ? parsed.data : null;
    if (l && (l.title !== next.legend.title || l.scope !== next.legend.scope)) next = { ...next, legend: l };
  }
  return next;
}

function sameStyle(a: MarkupStyle, b: MarkupStyle): boolean {
  return (
    a.color === b.color &&
    a.width === b.width &&
    a.fontSize === b.fontSize &&
    a.fill === b.fill &&
    a.opacity === b.opacity &&
    a.font === b.font &&
    a.bold === b.bold &&
    a.italic === b.italic &&
    a.underline === b.underline &&
    a.strike === b.strike &&
    a.align === b.align &&
    a.cloud === b.cloud &&
    a.lineStart === b.lineStart &&
    a.lineEnd === b.lineEnd &&
    a.textColor === b.textColor &&
    a.highlight === b.highlight &&
    a.hideCaption === b.hideCaption &&
    (a.dash ?? []).join() === (b.dash ?? []).join()
  );
}

/** Sets `key` to `value`, or removes it when `value` is undefined. */
function setOr<K extends keyof MarkupStyle>(style: MarkupStyle, key: K, value: MarkupStyle[K] | undefined): void {
  if (value === undefined) delete style[key];
  else style[key] = value;
}

/** Whether `m` shows text the format bar can format (a text box, typewriter, callout or Cloud+). */
export function hasTextFormat(m: Markup): boolean {
  return m.type === "text" || m.type === "typewriter" || m.type === "callout" || m.type === "cloudplus";
}

/** The format painter's copy of `m`: its style (D2: not its subject or text). */
export function formatOf(m: Markup): MarkupStyle {
  return { ...m.style };
}

/** `m` with a copied format: the style fields it has (no fill copied: none, when it can have one). */
export function withFormat(m: Markup, format: MarkupStyle): Markup {
  return withChange(m, {
    color: format.color,
    width: format.width,
    fontSize: format.fontSize,
    opacity: format.opacity ?? 1,
    fill: format.fill ?? null,
    font: format.font ?? null,
    align: format.align ?? null,
    bold: format.bold ?? false,
    italic: format.italic ?? false,
    underline: format.underline ?? false,
    strike: format.strike ?? false,
    dash: format.dash ?? null,
    cloud: format.cloud ?? false,
    lineStart: format.lineStart ?? null,
    lineEnd: format.lineEnd ?? null,
    textColor: format.textColor ?? null,
    highlight: format.highlight ?? false,
    hideCaption: format.hideCaption ?? false,
  });
}
