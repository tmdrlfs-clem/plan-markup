// What each tool's hint says (tool-hint.tsx shows it): "Name: what to do", then
// the keys. Short enough for two lines; the shortcuts dialog holds the rest.

import type { SprinklerWay } from "@/features/editor";
import type { ViewerTool } from "@/features/viewer";

/** Review S3: a page past the segment cap. */
export const SNAP_PARTIAL_NOTE = "This page is very large: snapping covers only part of its linework.";

const STOP = "Esc: stop.";
/** The keys of the tools that place points. */
const SNAPS = `Alt: no snapping. Shift: 45° steps. ${STOP}`;
const CLOSES = "Enter, a double-click or a click on the first corner closes it. Backspace: take the last corner back.";
const BOX = "drag from corner to corner, or click both.";
const TYPING = "Enter: new line. Esc, Ctrl+Enter or a click elsewhere: done.";
const STROKE = `Shift: straight. ${STOP}`;
const WORDS = `drag across the words. ${STOP}`;
const COVERS = "The PDF itself changes when you flatten or export.";

const TOOL_HINTS: Partial<Record<ViewerTool, string>> = {
  zoom: `Zoom: click to zoom in, Alt+click to zoom out, or drag a box to zoom to it. ${STOP}`,
  snapshot: `Snapshot: drag a box; it goes to the clipboard as an image. ${STOP}`,
  capture: `Capture: drag a box; its lines and text are copied as markups. Ctrl+V pastes them. ${STOP}`,
  selectarea: `Select Area: drag a box; that part of the drawing is copied. Ctrl+V pastes it on any drawing. ${STOP}`,
  link: `Link: drag a box, then give its web or email address. ${STOP}`,
  attachment: `File attachment: click where its paperclip goes. ${STOP}`,
  length: `Length: click the start, then the end. ${SNAPS}`,
  polylength: `Polylength: click each point; Enter or a double-click finishes. Backspace: take the last point back. ${SNAPS}`,
  area: `Area: click each corner. ${CLOSES} ${SNAPS}`,
  count: "Count: click each item. Enter, a double-click or Esc finishes. Backspace: take the last one back.",
  angle: `Angle: click a point on the first leg, the corner, then a point on the second leg. ${SNAPS}`,
  radius: `Radius: click three points on the circle or arc. ${SNAPS}`,
  diameter: `Diameter: click three points on the circle or arc. ${SNAPS}`,
  fill: "Dynamic fill: click inside a room to fill it. Alt+click a wall so only walls stop it. Shift+drag adds, Ctrl+drag erases. Enter: add the area. Esc: discard it.",
  line: `Line: click the start, then the end. ${SNAPS}`,
  arrow: `Arrow: click the start, then the point it points to. ${SNAPS}`,
  polyline: `Polyline: click each point; Enter or a double-click finishes. Backspace: take the last point back. ${SNAPS}`,
  polygon: `Polygon: click each corner. ${CLOSES} ${SNAPS}`,
  arc: `Arc: click the start and the end, then a point it passes through. ${SNAPS}`,
  dimension: `Dimension: click the two points, then where its line goes. ${SNAPS}`,
  rectangle: `Rectangle: ${BOX} Alt: no snapping. Shift: a square. ${STOP}`,
  ellipse: `Ellipse: ${BOX} Alt: no snapping. Shift: a circle. ${STOP}`,
  cloud: `Cloud: click each corner. ${CLOSES} ${SNAPS}`,
  text: `Text box: ${BOX} ${TYPING}`,
  textcloud: `Text box (cloud border): ${BOX} ${TYPING}`,
  callout: `Callout: click what it points to, then where the text goes. ${TYPING}`,
  typewriter: `Typewriter: click where the text starts. ${TYPING}`,
  note: `Note: click where it goes. ${TYPING}`,
  cloudplus: `Cloud+: click the cloud's corners and close it on the first one (or Enter), then click where the text goes. ${TYPING}`,
  pen: `Pen: drag to draw. ${STROKE}`,
  highlight: `Highlight: drag over the drawing. ${STROKE}`,
  image: `Image: click where its centre goes, then drag its handles to resize it. ${STOP}`,
  underline: `Underline: ${WORDS}`,
  strikethrough: `Strikethrough: ${WORDS}`,
  texthighlight: `Text highlight: ${WORDS}`,
  squiggly: `Squiggly underline: ${WORDS}`,
  replacetext: `Replace text: drag across the words, then type the new ones. ${STOP}`,
  edittext: "Edit text: drag across the words, or drag a box over text that is lines or a picture, and type the new text. White covers the old text. Esc: done.",
  selecttext: `Select text: drag across the words to copy them. ${STOP}`,
  inserttext: `Insert text: click where the text goes, then type it. ${STOP}`,
  whiteout: `White-out: ${BOX} ${COVERS} ${STOP}`,
  whiteoutpolygon: `White-out polygon: click each corner. ${CLOSES} ${COVERS} ${STOP}`,
  eraser: `Eraser: drag over the drawing to brush it out. ${COVERS} ${STOP}`,
  stamp: `Tool: click where its centre goes; click again for the next. ${STOP}`,
  revision: "Revision stamp: click where it goes. Its text is in Properties.",
  legend: "Legend: click where it goes. It lists this page's devices and stays up to date; its title and scope are in Properties.",
};

/** The modes the Sprinkler panel puts the Stamp, Line, Rectangle and Area tools in. */
export type SprinklerModes = {
  heads: boolean;
  picking: boolean;
  pipes: boolean;
  /** The way of designing chosen (null: none yet). */
  way: SprinklerWay | null;
  room: "rectangle" | "area" | "fill" | null;
};

const HEADS_STAY = `Drag moves one, Delete removes one. ${STOP}`;
const HEAD_HINTS: Record<SprinklerWay, string> = {
  heads: `Head: click where each head goes. ${HEADS_STAY}`,
  flexi: `Head: click where each head goes, beside a pipe; its flexi joins it. Click a head that is there to join it. ${HEADS_STAY}`,
  exposed: `Head: click on the pipe where a head goes. ${HEADS_STAY}`,
  auto: `Head: click where each head goes, then choose Pipe and draw it past them. ${HEADS_STAY}`,
};
const PIPE_HINTS: Record<Exclude<SprinklerWay, "heads">, string> = {
  flexi: `Pipe: click its start, then its end. Then choose Head and click beside it. ${SNAPS}`,
  exposed: `Pipe: click its start, then its end; heads come up along it. ${SNAPS}`,
  auto: `Pipe: click its start, then its end; the heads near it are connected. ${SNAPS}`,
};

export function toolHintOf(tool: ViewerTool, modes: SprinklerModes): string | null {
  if (tool === "stamp" && modes.heads) return HEAD_HINTS[modes.way ?? "heads"];
  if (tool === "stamp" && modes.picking) return `Dimensions: click one to switch it off, or a faint one to switch it on again. ${STOP}`;
  if (tool === "line" && modes.pipes) return PIPE_HINTS[modes.way === "flexi" || modes.way === "auto" ? modes.way : "exposed"];
  if (tool === "rectangle" && modes.room === "rectangle") return `Room: click one corner, then the opposite one, on the inside faces of its walls. Alt: no snapping. ${STOP}`;
  if (tool === "area" && modes.room === "area") return `Room: click each corner on the inside faces of its walls. ${CLOSES} ${SNAPS}`;
  return TOOL_HINTS[tool] ?? null;
}
