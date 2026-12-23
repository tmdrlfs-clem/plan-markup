"use client";

import {
  Angle,
  Camera,
  Crop,
  SquareDashedMousePointer,
  Link2,
  Paperclip,
  ArrowUpRight,
  ChevronDown,
  Circle,
  Cloud,
  CloudCog,
  Diameter,
  Eraser,
  Hand,
  Hash,
  Hexagon,
  Highlighter,
  ImagePlus,
  MessageSquareText,
  MousePointer2,
  Octagon,
  PaintBucket,
  Pen,
  Pentagon,
  Radius,
  Route,
  Ruler,
  RulerDimensionLine,
  Slash,
  Spline,
  Square,
  SquareDashed,
  Stamp,
  FileBadge,
  TableProperties,
  StickyNote,
  Strikethrough,
  Type,
  TextCursorInput,
  TextSelect,
  type LucideIcon,
  TypeOutline,
  Underline,
  ZoomIn,
} from "lucide-react";
import { useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Toolbar as ToolbarPrimitive } from "radix-ui";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@/components/ui/menu";
import { ArcIcon, TextCloudIcon, InsertTextIcon, ReplaceTextIcon, SprinklerHeadIcon, SquigglyIcon, TextHighlightIcon } from "@/components/ui/extra-icons";
import { Toolbar, ToolbarButton, ToolbarSeparator, ToolbarToggleGroup, ToolbarToggleItem } from "@/components/ui/toolbar";
import { dismissHint, showHint } from "@/components/ui/hint-store";
import { dimensionPickStore, headPlaceStore, pipeDrawStore, pipeSettingsStore, pickAttachmentFile, pickImageFile } from "@/features/editor";
import { hasDocument, isCoverTool, isLineTool, isMeasureTool, isTextMarkTool, isTextTool, type CoverTool, type TextMarkTool, pickTool, viewerStore, type LineTool, type TextTool, type MeasureTool, type ViewerTool } from "@/features/viewer";

import { COMMAND_ITEMS, NO_DRAWING, type CommandEnv } from "./command-items";
import { LayoutDnd, SortableSurface, SortableTool } from "./rearrange-tools";
import { SURFACES, isSeparator, shownItems, type Surface } from "./tool-layout";
import { toolLayoutStore } from "./tool-layout-store";

interface Tool {
  id: string;
  label: string;
  icon: LucideIcon;
  /** None for tools without a default key (Story 4.9, D5: Angle, Radius, Diameter). */
  shortcut?: string;
}

/**
 * Tools that work today: Select and Pan (Story 3.2), and Length (snapping from
 * Story 4.1, measuring from Story 4.5). The others arrive with the editor.
 */
const LIVE_TOOLS: ReadonlySet<string> = new Set<ViewerTool>(["select", "pan", "zoom", "snapshot", "capture", "selectarea", "length", "polylength", "area", "count", "angle", "radius", "diameter", "line", "arrow", "polyline", "polygon", "arc", "rectangle", "ellipse", "cloud", "text", "callout", "typewriter", "note", "cloudplus", "pen", "highlight", "image", "dimension", "underline", "strikethrough", "texthighlight", "squiggly", "replacetext", "selecttext", "edittext", "inserttext", "textcloud", "link", "attachment", "whiteout", "whiteoutpolygon", "eraser", "revision", "legend"]);

export const SNAP_PREVIEW_HINT_ID = "snap-preview";
/** Review S3: a page past the segment cap. */
export const SNAP_PARTIAL_NOTE = "This page is very large: snapping covers only part of its linework.";
export const SNAP_PREVIEW_HINT =
  "Length: click the start and the end point. Points snap to the drawing (Alt: off, Shift: 45° steps). Esc cancels a measurement; Esc again returns to Select.";
/** Story 4.6: the HintBar while Polylength is armed. */
export const POLYLENGTH_HINT =
  "Polylength: click each vertex; double-click or Enter finishes. Backspace removes the last vertex. Points snap to the drawing (Alt: off, Shift: 45° steps). Esc cancels a measurement; Esc again returns to Select.";
/** Story 4.8: the HintBar while Area or Count is armed. */
export const AREA_HINT =
  "Area: click each corner; double-click, Enter or a click on the first corner closes it. Backspace removes the last corner. Points snap to the drawing (Alt: off, Shift: 45° steps). Esc cancels; Esc again returns to Select.";
export const COUNT_HINT = "Count: click each item. Enter, a double-click or Esc finishes the count. Backspace removes the last marker.";
/** Story 4.9: the HintBar while Angle, Radius or Diameter is armed. */
export const ANGLE_HINT =
  "Angle: click the start of the first leg, the corner, then the end of the second leg. Backspace removes the last point. Points snap to the drawing (Alt: off, Shift: 45° steps). Esc cancels; Esc again returns to Select.";
export const CIRCLE_HINT =
  "Radius / Diameter: click three points on the circle or arc. Backspace removes the last point. Points snap to the drawing (Alt: off, Shift: 45° steps). Esc cancels; Esc again returns to Select.";
/** Story 4.10: the HintBar while Dynamic fill is armed. */
export const FILL_HINT =
  "Dynamic fill: click inside a room; the fill spreads to the drawing's lines at once. Alt+click a wall so only walls stop it. Shift + drag paints, Ctrl + drag erases, Ctrl+Z undoes a stroke. Enter adds the area; Esc discards the fill, Esc again returns to Select.";
/** Story 5.4: the HintBar while a straight-line markup tool is armed. */
const SNAPS = "Points snap to the drawing (Alt: off, Shift: 45° steps).";
export const LINE_HINT = `Line: click the start and the end point. ${SNAPS} Esc cancels; Esc again returns to Select.`;
export const ARROW_HINT = `Arrow: click the start, then the point the arrow points to. ${SNAPS} Esc cancels; Esc again returns to Select.`;
export const POLYLINE_HINT = `Polyline: click each vertex; double-click or Enter finishes. Backspace removes the last vertex. ${SNAPS} Esc cancels; Esc again returns to Select.`;
export const ARC_HINT = `Arc: click the start and the end, then a point the arc passes through. ${SNAPS} Esc cancels; Esc again returns to Select.`;
export const POLYGON_HINT = `Polygon: click each corner; double-click, Enter or a click on the first corner closes it. Backspace removes the last corner. ${SNAPS} Esc cancels; Esc again returns to Select.`;
/** Story 5.5: the HintBar while Rectangle, Ellipse or Cloud is armed. */
const BOX_SNAPS = "Points snap to the drawing (Alt: off, Shift on the diagonal: a square).";
export const RECTANGLE_HINT = `Rectangle: drag from one corner to the opposite one, or click both. ${BOX_SNAPS} Esc cancels; Esc again returns to Select.`;
export const ELLIPSE_HINT = `Ellipse: drag across its box from corner to corner, or click both. ${BOX_SNAPS.replace("a square", "a circle")} Esc cancels; Esc again returns to Select.`;
export const CLOUD_HINT = `Cloud: click each corner; double-click, Enter or a click on the first corner closes it. Backspace removes the last corner. ${SNAPS} Esc cancels; Esc again returns to Select.`;
/** Story 5.6: the HintBar while a text tool is armed. */
const TYPING = "Type the text; Enter is a new line. Esc, Ctrl+Enter or a click elsewhere adds it.";
export const TEXT_HINT = `Text box: drag from one corner to the opposite one, or click both. ${TYPING}`;
export const CALLOUT_HINT = `Callout: click the point the leader points to, then where the text goes. ${TYPING}`;
export const TYPEWRITER_HINT = `Typewriter: click where the text starts. ${TYPING}`;
export const NOTE_HINT = `Note: click where the note goes. ${TYPING}`;
export const CLOUD_PLUS_HINT = `Cloud+: click each corner of the cloud and close it on the first corner (or Enter), then click where the text goes. ${TYPING}`;
/** Story 5.7: the HintBar while Pen or Highlight is armed. */
const STROKE = "Shift holds the stroke horizontal or vertical. Esc while drawing drops the stroke; Esc again returns to Select.";
export const PEN_HINT = `Pen: drag to draw freehand. ${STROKE}`;
export const HIGHLIGHT_HINT = `Highlight: drag over the sheet to highlight it. ${STROKE}`;
/** Story 5.8: the HintBar while Image (an image picked) or Dimension is armed. */
export const IMAGE_HINT = "Image: click where the image goes (its centre); then drag its handles to resize it. Esc cancels.";
/** Story 5.9: the HintBar while Underline or Strikethrough is armed, and why they are off on an image-only page. */
const MARKS = "Drag across the words to mark (from a word); the release marks them. Esc while dragging cancels; Esc again returns to Select.";
export const UNDERLINE_HINT = `Underline: ${MARKS}`;
export const STRIKETHROUGH_HINT = `Strikethrough: ${MARKS}`;
export const TEXT_HIGHLIGHT_HINT = `Text highlight: ${MARKS}`;
export const SQUIGGLY_HINT = `Squiggly underline: ${MARKS}`;
export const REPLACE_TEXT_HINT = "Replace text: drag across the words to replace (from a word); the release strikes them through and asks for their replacement. Esc returns to Select.";
export const EDIT_TEXT_HINT = "Edit text: drag across the words to change (from a word), or drag a box over text that is lines or a picture; type the new text in place. The old text is covered with white. Esc ends the typing.";
export const SELECT_TEXT_HINT = "Select text: drag across the words (from a word); the release copies them to the clipboard. Esc returns to Select.";
export const TEXT_CLOUD_HINT = `Text box (cloud border): drag from one corner to the opposite one, or click both. ${TYPING}`;
export const INSERT_TEXT_HINT = "Insert text: click where the text goes; a caret marks it and you type the text to insert. Esc returns to Select.";
export const NO_PAGE_TEXT = "This page is an image: it has no text to mark";
/** Story 5.11: the HintBar while White-out or the Eraser is armed. */
const COVERS = "It hides the drawing on screen; the PDF is not changed until you flatten or export.";
export const WHITEOUT_HINT = `White-out: drag from one corner to the opposite one, or click both. ${COVERS} Esc cancels; Esc again returns to Select.`;
export const WHITEOUT_POLYGON_HINT = `White-out polygon: click each corner; double-click, Enter or a click on the first corner closes it. Backspace removes the last corner. ${COVERS} Esc cancels; Esc again returns to Select.`;
export const ERASER_HINT = `Eraser: drag over the drawing to brush it out. ${COVERS} Esc while drawing drops the stroke; Esc again returns to Select.`;
/** Story 7.3: the HintBar while a Tool Chest tool is armed. */
export const REVISION_HINT = "Revision stamp: click where it goes. Edit its revision, description, author and date in Properties.";
/** Story 7.8. */
export const LEGEND_HINT = "Legend: click where it goes. It lists the devices placed on this page with their counts and keeps them up to date. Set its title and scope (page or document) in Properties.";
export const STAMP_HINT = "Tool: click where it goes (its centre); it stays armed for the next. S arms the last tool again. Esc returns to Select.";
/** The Stamp tool in head mode (the Sprinkler panel's Head). */
export const HEAD_HINT = "Head: click where each sprinkler head goes; the circle shows how far it covers. Esc returns to Select; there, drag a head to move it.";
/** The Stamp tool picking site dimensions (the Sprinkler panel's Choose). */
export const PICK_DIMENSIONS_HINT = "Choose dimensions: click one to switch it off, or a faint one to switch it on again. Esc returns to Select.";
/** The Line tool in pipe mode (the Sprinkler panel's Pipe). */
export const PIPE_HINT = `Pipe: click its start, then its end; heads come up along it at the head spacing set in the Sprinkler panel. ${SNAPS} Esc cancels; Esc again returns to Select.`;
/** The same while a pipe connects the heads beside it (flexi or branch). */
export const PIPE_CONNECT_HINT = `Pipe: click its start, then its end; heads within the connect distance set in the Sprinkler panel are connected to it. ${SNAPS} Esc cancels; Esc again returns to Select.`;
export const DIMENSION_HINT = `Dimension: click the two points to dimension, then where its line goes. ${SNAPS} Esc cancels; Esc again returns to Select.`;
export const ATTACHMENT_HINT = "File attachment: click where its paperclip goes. Esc cancels.";
export const LINK_HINT = "Link: drag a box over what the link is for, then give its web or email address. Esc cancels; Esc again returns to Select.";
export const SNAPSHOT_HINT = "Snapshot: drag a box; what it shows goes to the clipboard as an image. Esc returns to Select.";
export const SELECT_AREA_HINT = "Select Area: drag a box over the drawing; that part is copied as it is (vector). Ctrl+V pastes it on any drawing, a new blank one too, and its corners resize it. Esc returns to Select.";
export const CAPTURE_HINT = "Capture: drag a box over the drawing; its lines and text there are copied as markups (transparent, one group). Ctrl+V pastes them. Esc returns to Select.";
export const ZOOM_HINT = "Zoom: click to zoom in, Alt + click to zoom out; drag a box to zoom to it. Esc returns to Select.";
const TOOL_HINTS: Partial<Record<ViewerTool, string>> = {
  zoom: ZOOM_HINT,
  snapshot: SNAPSHOT_HINT,
  capture: CAPTURE_HINT,
  selectarea: SELECT_AREA_HINT,
  link: LINK_HINT,
  attachment: ATTACHMENT_HINT,
  length: SNAP_PREVIEW_HINT,
  polylength: POLYLENGTH_HINT,
  area: AREA_HINT,
  count: COUNT_HINT,
  angle: ANGLE_HINT,
  radius: CIRCLE_HINT,
  diameter: CIRCLE_HINT,
  fill: FILL_HINT,
  line: LINE_HINT,
  arrow: ARROW_HINT,
  polyline: POLYLINE_HINT,
  polygon: POLYGON_HINT,
  arc: ARC_HINT,
  rectangle: RECTANGLE_HINT,
  ellipse: ELLIPSE_HINT,
  cloud: CLOUD_HINT,
  text: TEXT_HINT,
  callout: CALLOUT_HINT,
  typewriter: TYPEWRITER_HINT,
  note: NOTE_HINT,
  cloudplus: CLOUD_PLUS_HINT,
  pen: PEN_HINT,
  highlight: HIGHLIGHT_HINT,
  image: IMAGE_HINT,
  dimension: DIMENSION_HINT,
  underline: UNDERLINE_HINT,
  strikethrough: STRIKETHROUGH_HINT,
  texthighlight: TEXT_HIGHLIGHT_HINT,
  squiggly: SQUIGGLY_HINT,
  replacetext: REPLACE_TEXT_HINT,
  inserttext: INSERT_TEXT_HINT,
  textcloud: TEXT_CLOUD_HINT,
  selecttext: SELECT_TEXT_HINT,
  edittext: EDIT_TEXT_HINT,
  whiteout: WHITEOUT_HINT,
  whiteoutpolygon: WHITEOUT_POLYGON_HINT,
  eraser: ERASER_HINT,
  stamp: STAMP_HINT,
  revision: REVISION_HINT,
  legend: LEGEND_HINT,
};
export const EDITOR_LATER = "Arrives with the markup editor";

/**
 * The rail's own tools, one item each (customizable tools: the layout puts them
 * on the rail or the toolbar). Select and Pan work with a drawing open.
 */
export const SINGLE_TOOLS: readonly Tool[] = [
  { id: "select", label: "Select", icon: MousePointer2, shortcut: "V" },
  { id: "pan", label: "Pan", icon: Hand, shortcut: "Shift+V" },
  // Click zooms in, Alt + click out; a drag zooms to the box (Alt + drag out).
  { id: "zoom", label: "Zoom", icon: ZoomIn, shortcut: "Z" },
  // Drag a box: the sheet and its markups there go to the clipboard as an image.
  { id: "snapshot", label: "Snapshot", icon: Camera },
  // Capture (2026-11-24): drag a box; the drawing's own lines and text there become markups on the clipboard.
  { id: "capture", label: "Capture", icon: Crop },
  // Select Area (2026-11-25): drag a box; that part of the sheet, vector, goes to the clipboard to paste and resize.
  { id: "selectarea", label: "Select Area", icon: SquareDashedMousePointer },
  { id: "rectangle", label: "Rectangle", icon: Square, shortcut: "R" },
  { id: "ellipse", label: "Ellipse", icon: Circle, shortcut: "E" },
  { id: "pen", label: "Pen", icon: Pen, shortcut: "P" },
  { id: "highlight", label: "Highlight", icon: Highlighter, shortcut: "H" },
  // Story 5.8: Image picks a file first (no key, D4).
  { id: "image", label: "Image", icon: ImagePlus },
  // A paperclip carrying a file (picked first, like Image).
  { id: "attachment", label: "File attachment", icon: Paperclip },
  { id: "stamp", label: "Stamp", icon: Stamp, shortcut: "S" },
  // Story 7.7: no key (D).
  { id: "revision", label: "Revision stamp", icon: FileBadge },
  // Story 7.8: no key (D).
  { id: "legend", label: "Legend", icon: TableProperties },
  { id: "sprinkler-zone", label: "Sprinkler zone", icon: SprinklerHeadIcon, shortcut: "J" },
];
const SINGLE_BY_ID: ReadonlyMap<string, Tool> = new Map(SINGLE_TOOLS.map((t) => [t.id, t]));

/**
 * The measuring tools, in one slot: the rail shows the armed (or last armed) one and a menu
 * lists them all, as Revu's measure flyout does (founder 2026-11-01: the rail no longer
 * fits 768 px screens with one button per tool).
 */
export const MEASURE_TOOLS: readonly (Tool & { id: MeasureTool })[] = [
  { id: "length", label: "Length", icon: Ruler, shortcut: "Shift+Alt+L" },
  { id: "polylength", label: "Polylength", icon: Route, shortcut: "Shift+Alt+Q" },
  { id: "area", label: "Area", icon: Pentagon, shortcut: "Shift+Alt+A" },
  { id: "count", label: "Count", icon: Hash, shortcut: "Shift+Alt+C" },
  { id: "angle", label: "Angle", icon: Angle },
  { id: "radius", label: "Radius", icon: Radius },
  { id: "diameter", label: "Diameter", icon: Diameter },
  { id: "fill", label: "Dynamic fill", icon: PaintBucket, shortcut: "J" },
];
export const MORE_MEASURE_TOOLS = "More measure tools";

/** Story 5.4 (D4): the straight-line markup tools, in one slot as the measuring tools are; 5.8: Dimension too (no key, D4). */
type LineSlotTool = LineTool | "dimension";
const isLineSlotTool = (tool: ViewerTool): tool is LineSlotTool => isLineTool(tool) || tool === "dimension";
export const LINE_TOOLS: readonly (Tool & { id: LineSlotTool })[] = [
  { id: "line", label: "Line", icon: Slash, shortcut: "L" },
  { id: "arrow", label: "Arrow", icon: ArrowUpRight, shortcut: "A" },
  { id: "polyline", label: "Polyline", icon: Spline, shortcut: "Shift+N" },
  { id: "polygon", label: "Polygon", icon: Hexagon, shortcut: "Shift+P" },
  { id: "arc", label: "Arc", icon: ArcIcon },
  { id: "dimension", label: "Dimension", icon: RulerDimensionLine },
];
export const MORE_LINE_TOOLS = "More line tools";

/** Story 5.6 (D4): Cloud and Cloud+ share the Cloud slot; the text tools the Text box slot. */
type CloudTool = "cloud" | "cloudplus";
const isCloudTool = (tool: ViewerTool): tool is CloudTool => tool === "cloud" || tool === "cloudplus";
export const CLOUD_TOOLS: readonly (Tool & { id: CloudTool })[] = [
  { id: "cloud", label: "Cloud", icon: Cloud, shortcut: "C" },
  { id: "cloudplus", label: "Cloud+", icon: CloudCog, shortcut: "K" },
];
export const MORE_CLOUD_TOOLS = "More cloud tools";
type TextSlotTool = Exclude<TextTool, "cloudplus"> | "inserttext" | "link";
const isTextSlotTool = (tool: ViewerTool): tool is TextSlotTool => (isTextTool(tool) && tool !== "cloudplus") || tool === "inserttext" || tool === "link";
export const TEXT_TOOLS: readonly (Tool & { id: TextSlotTool })[] = [
  { id: "text", label: "Text box", icon: Type, shortcut: "T" },
  { id: "callout", label: "Callout", icon: MessageSquareText, shortcut: "Q" },
  { id: "typewriter", label: "Typewriter", icon: TypeOutline },
  { id: "note", label: "Note", icon: StickyNote },
  { id: "textcloud", label: "Text box (cloud border)", icon: TextCloudIcon },
  { id: "inserttext", label: "Insert text", icon: InsertTextIcon },
  // A box that opens a web or mail address (in this slot: the rail stays short enough for a 720 px window).
  { id: "link", label: "Link", icon: Link2 },
];
export const MORE_TEXT_TOOLS = "More text tools";
/** Story 5.9: Underline and Strikethrough share a slot (no keys, D4). */
export const TEXT_MARK_TOOLS: readonly (Tool & { id: TextMarkTool })[] = [
  { id: "underline", label: "Underline", icon: Underline },
  { id: "strikethrough", label: "Strikethrough", icon: Strikethrough },
  { id: "texthighlight", label: "Text highlight", icon: TextHighlightIcon },
  { id: "squiggly", label: "Squiggly underline", icon: SquigglyIcon },
  { id: "replacetext", label: "Replace text", icon: ReplaceTextIcon },
  { id: "selecttext", label: "Select text", icon: TextSelect },
  { id: "edittext", label: "Edit text", icon: TextCursorInput },
];
export const MORE_TEXT_MARK_TOOLS = "More text markup tools";
/** Story 5.11: the cover tools share a slot (D4: Shift+W White-out; the others have no key). */
export const COVER_TOOLS: readonly (Tool & { id: CoverTool })[] = [
  { id: "whiteout", label: "White-out", icon: SquareDashed, shortcut: "Shift+W" },
  { id: "whiteoutpolygon", label: "White-out polygon", icon: Octagon },
  { id: "eraser", label: "Eraser", icon: Eraser },
];
export const MORE_COVER_TOOLS = "More white-out tools";


/**
 * Story 8.5 (UX-DR39): ArrowUp / ArrowDown on a flyout's "More" button move along the
 * vertical rail like on every other rail button (a menu trigger would open its menu on
 * ArrowDown and trap keyboard users there); Enter, Space or ArrowLeft open the menu.
 */
export function railArrowKey(event: KeyboardEvent<HTMLElement>): void {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "ArrowLeft") return;
  event.preventDefault();
  if (event.key === "ArrowLeft") {
    event.currentTarget.click();
    return;
  }
  const rail = event.currentTarget.closest("[role='toolbar']");
  if (!rail) return;
  const items = Array.from(rail.querySelectorAll<HTMLElement>("[data-radix-collection-item]")).filter((el) => !el.hasAttribute("disabled") && el.getAttribute("data-disabled") === null);
  const at = items.indexOf(event.currentTarget);
  const next = items[(at + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length];
  next?.focus();
}

type Orientation = "horizontal" | "vertical";
const sizeOf = (orientation: Orientation) => (orientation === "vertical" ? "md" : "sm");

/**
 * Tools sharing one slot (Measure, Story 4.11; Lines, Story 5.4): the slot shows the armed
 * (or last armed) one and a menu lists them all. Tools the layout hides leave the menu; a
 * hidden tool armed by its key still shows in the slot while it is armed.
 */
function FlyoutGroup({
  slot,
  tools,
  open,
  active,
  unavailable = null,
  orientation = "vertical",
}: {
  slot: Slot;
  /** The slot's tools the layout shows. */
  tools: readonly (Tool & { id: ViewerTool })[];
  open: boolean;
  active: ViewerTool;
  /** Story 5.9: why the slot's tools cannot be used here (they are disabled with it); null: they can. */
  unavailable?: string | null;
  orientation?: Orientation;
}) {
  const usable = open && unavailable === null;
  const reason = open ? (unavailable ?? NO_DRAWING) : NO_DRAWING;
  const [last, setLast] = useState<ViewerTool | null>(null);
  // The slot follows the armed tool, whatever armed it (rail, menu or shortcut).
  if (slot.member(active) && active !== last) setLast(active);
  const [menuOpen, setMenuOpen] = useState(false);
  if (tools.length === 0) return null;
  const shown = (slot.member(active) ? slot.tools.find((t) => t.id === active) : undefined) ?? tools.find((t) => t.id === last) ?? tools[0];
  const vertical = orientation === "vertical";
  return (
    <>
      <ToolbarToggleGroup
        type="single"
        aria-label={slot.label}
        className={vertical ? "flex-col" : undefined}
        value={open && active === shown.id ? active : ""}
        onValueChange={(value: string) => {
          // The active tool again ("" from the group) keeps it, as the plain tool (the Line tool may be drawing pipes).
          pickTool((value || shown.id) as ViewerTool);
        }}
      >
        <ToolbarToggleItem
          value={shown.id}
          label={shown.label}
          icon={shown.icon}
          shortcut={shown.shortcut}
          size={sizeOf(orientation)}
          disabled={!usable}
          disabledReason={reason}
        />
      </ToolbarToggleGroup>
      {tools.length > 1 ? (
        <Menu open={usable && menuOpen} onOpenChange={(next) => setMenuOpen(usable && next)}>
          <MenuTrigger asChild>
            <ToolbarButton
              label={slot.more}
              icon={ChevronDown}
              size="xs"
              className={vertical ? "h-4 w-8" : "-ml-1 h-7 w-4"}
              disabled={!usable}
              disabledReason={reason}
              onKeyDown={vertical ? railArrowKey : undefined}
            />
          </MenuTrigger>
          <MenuContent side={vertical ? "left" : "bottom"} align="start">
            <MenuRadioGroup value={slot.member(active) ? active : ""} onValueChange={(value) => pickTool(value as ViewerTool)}>
              {tools.map((tool) => (
                <MenuRadioItem key={tool.id} value={tool.id} shortcut={tool.shortcut}>
                  {tool.label}
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuContent>
        </Menu>
      ) : null}
    </>
  );
}

/** The Image and File attachment pickers (hidden inputs owned by the rail, wherever their buttons are). */
const pickers: { image: HTMLInputElement | null; file: HTMLInputElement | null } = { image: null, file: null };

/** A run of tool buttons (the tools not yet live are disabled); Image (Story 5.8) and File attachment ask for their file first. */
function ToolGroup({ label, tools, open, active, orientation = "vertical" }: { label: string; tools: readonly Tool[]; open: boolean; active: ViewerTool; orientation?: Orientation }) {
  return (
    <ToolbarToggleGroup
      type="single"
      aria-label={label}
      className={orientation === "vertical" ? "flex-col" : undefined}
      value={open && LIVE_TOOLS.has(active) ? active : ""}
      onValueChange={(value: string) => {
        // Clicking the active tool again keeps it: a tool is always active.
        if (value === "image") pickers.image?.click();
        else if (value === "attachment") pickers.file?.click();
        else if (LIVE_TOOLS.has(value)) pickTool(value as ViewerTool);
      }}
    >
      {tools.map((tool) => (
        // `contents`: no box of its own; the right-click menu finds the tool by its id.
        <div key={tool.id} className="contents" data-layout-id={tool.id}>
          <ToolbarToggleItem
            value={tool.id}
            label={tool.label}
            icon={tool.icon}
            shortcut={tool.shortcut}
            size={sizeOf(orientation)}
            disabled={!(open && LIVE_TOOLS.has(tool.id))}
            disabledReason={open ? EDITOR_LATER : NO_DRAWING}
          />
        </div>
      ))}
    </ToolbarToggleGroup>
  );
}

interface Slot {
  label: string;
  more: string;
  tools: readonly (Tool & { id: ViewerTool })[];
  member: (tool: ViewerTool) => boolean;
}

/** The shared slots by layout id (tool-layout.ts SLOT_MEMBERS lists the same tools). */
export const SLOTS: Readonly<Record<string, Slot>> = {
  "slot:lines": { label: "Lines", more: MORE_LINE_TOOLS, tools: LINE_TOOLS, member: isLineSlotTool },
  "slot:clouds": { label: "Clouds", more: MORE_CLOUD_TOOLS, tools: CLOUD_TOOLS, member: isCloudTool },
  "slot:text": { label: "Text", more: MORE_TEXT_TOOLS, tools: TEXT_TOOLS, member: isTextSlotTool },
  "slot:textmark": { label: "Text markup", more: MORE_TEXT_MARK_TOOLS, tools: TEXT_MARK_TOOLS, member: isTextMarkTool },
  "slot:measure": { label: "Measure", more: MORE_MEASURE_TOOLS, tools: MEASURE_TOOLS, member: isMeasureTool },
  "slot:cover": { label: "White-out", more: MORE_COVER_TOOLS, tools: COVER_TOOLS, member: isCoverTool },
};

/** A layout item's name and icon (the Customize tools dialog, the context menu, rearranging). */
export function layoutItemInfo(id: string): { label: string; icon: LucideIcon; tools?: readonly Tool[] } | null {
  const command = COMMAND_ITEMS[id];
  if (command) return { label: command.label, icon: command.icon };
  const tool = SINGLE_BY_ID.get(id);
  if (tool) return { label: tool.label, icon: tool.icon };
  const slot = SLOTS[id];
  if (slot) return { label: `${slot.label} tools`, icon: slot.tools[0].icon, tools: slot.tools };
  return null;
}

/** Renders one layout item at the size of its surface. */
function useRenderItem(surface: Surface, env: CommandEnv): { ids: string[]; renderOne: (id: string) => ReactNode; open: boolean; active: ViewerTool } {
  const layout = useStore(toolLayoutStore, (s) => s.layout);
  const editing = useStore(toolLayoutStore, (s) => s.editing);
  const open = useStore(viewerStore, hasDocument);
  const active = useStore(viewerStore, (s) => s.tool);
  // Story 5.9: an image-only page has no text to mark.
  const imageOnly = useStore(viewerStore, (s) => s.content?.imageOnly === true);
  const orientation: Orientation = surface === "rail" ? "vertical" : "horizontal";
  const size = sizeOf(orientation);
  const ids = shownItems(layout, surface, editing);
  const hidden = new Set(layout.hidden);
  const renderOne = (id: string): ReactNode => {
    if (isSeparator(id)) return <ToolbarSeparator className={orientation === "vertical" ? "my-1" : undefined} />;
    const command = COMMAND_ITEMS[id];
    if (command) return command.render({ size, env });
    const tool = SINGLE_BY_ID.get(id);
    if (tool) return <ToolGroup label={tool.label} tools={[tool]} open={open} active={active} orientation={orientation} />;
    const slot = SLOTS[id];
    if (!slot) return null;
    return (
      <FlyoutGroup
        slot={slot}
        tools={slot.tools.filter((t) => !hidden.has(t.id))}
        open={open}
        active={active}
        unavailable={id === "slot:textmark" && imageOnly ? NO_PAGE_TEXT : null}
        orientation={orientation}
      />
    );
  };
  return { ids, renderOne, open, active };
}

/**
 * Where each surface's buttons go while rearranging. The drag context lives only
 * while rearranging (RearrangeSurfaces), so its buttons are portalled into place.
 */
const arrangeTargets = createStore<Record<Surface, HTMLElement | null>>(() => ({ toolbar: null, rail: null }));

/** The buttons a surface shows, from the layout: runs of tools share a toggle group, as before. */
export function LayoutSurface({ surface, env }: { surface: Surface; env: CommandEnv }) {
  const editing = useStore(toolLayoutStore, (s) => s.editing);
  const { ids, renderOne, open, active } = useRenderItem(surface, env);
  const orientation: Orientation = surface === "rail" ? "vertical" : "horizontal";

  if (editing) {
    return (
      <div
        className="contents"
        ref={(el) => {
          if (arrangeTargets.getState()[surface] !== el) arrangeTargets.setState({ [surface]: el });
        }}
      />
    );
  }

  const out: ReactNode[] = [];
  let run: Tool[] = [];
  const flush = () => {
    if (run.length === 0) return;
    out.push(<ToolGroup key={run[0].id} label={run.length === 1 ? run[0].label : "Tools"} tools={run} open={open} active={active} orientation={orientation} />);
    run = [];
  };
  for (const id of ids) {
    const tool = SINGLE_BY_ID.get(id);
    if (tool) {
      run.push(tool);
      continue;
    }
    flush();
    out.push(
      <div key={id} className="contents" data-layout-id={id}>
        {renderOne(id)}
      </div>,
    );
  }
  flush();
  return <>{out}</>;
}

/** Right 44 px tool rail; every tool needs an open drawing. */
export function ToolRail({ onOpen = () => undefined, author = "" }: { onOpen?: () => void; author?: string }) {
  const open = useStore(viewerStore, hasDocument);
  const active = useStore(viewerStore, (s) => s.tool);
  // Stories 4.1 / 4.5 / 4.6: while a measuring tool is armed (whatever armed it), the HintBar says how it works.
  const placingHeads = useStore(headPlaceStore, (s) => s.heads);
  const pickingDimensions = useStore(dimensionPickStore, (s) => s.dimensions === true);
  const drawingPipes = useStore(pipeDrawStore, (s) => s.on);
  const connects = useStore(pipeSettingsStore, (s) => s.heads !== "along");
  const hint = !open ? null : active === "stamp" && placingHeads ? HEAD_HINT : active === "stamp" && pickingDimensions ? PICK_DIMENSIONS_HINT : active === "line" && drawingPipes ? (connects ? PIPE_CONNECT_HINT : PIPE_HINT) : (TOOL_HINTS[active] ?? null);
  const partial = useStore(viewerStore, (s) => s.snapPartial);
  useEffect(() => {
    if (!hint) return;
    showHint({ id: SNAP_PREVIEW_HINT_ID, variant: "info", text: partial ? `${hint} ${SNAP_PARTIAL_NOTE}` : hint });
    return () => dismissHint(SNAP_PREVIEW_HINT_ID);
  }, [hint, partial]);
  return (
    <Toolbar aria-label="Drawing tools" orientation="vertical" className="h-full overflow-y-auto">
      <LayoutSurface surface="rail" env={{ onOpen, author }} />
      {/* Story 5.8: the Image tool's file (PNG or JPEG; checked and decoded by the editor). */}
      <input
        ref={(el) => {
          pickers.image = el;
        }}
        type="file"
        accept="image/png,image/jpeg"
        aria-label="Image file"
        data-testid="image-file-input"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void pickImageFile(file);
        }}
      />
      {/* File attachment: any file up to 5 MB. */}
      <input
        ref={(el) => {
          pickers.file = el;
        }}
        type="file"
        aria-label="Attachment file"
        data-testid="attachment-file-input"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void pickAttachmentFile(file);
        }}
      />
    </Toolbar>
  );
}

const INERT_ENV: CommandEnv = { onOpen: () => undefined, author: "" };

function ArrangeSurface({ surface }: { surface: Surface }) {
  const { ids, renderOne } = useRenderItem(surface, INERT_ENV);
  const orientation: Orientation = surface === "rail" ? "vertical" : "horizontal";
  // The (inert) buttons need a toolbar around them: the portal keeps this component's context, not the toolbar's.
  return (
    <ToolbarPrimitive.Root asChild orientation={orientation} aria-label={surface === "rail" ? "Tool rail buttons (rearranging)" : "Toolbar buttons (rearranging)"}>
      <div className="contents">
        <SortableSurface surface={surface} ids={ids}>
          {ids.map((id) => (
            <SortableTool key={id} id={id} orientation={orientation} label={isSeparator(id) ? "Separator" : (layoutItemInfo(id)?.label ?? id)}>
              {renderOne(id)}
            </SortableTool>
          ))}
        </SortableSurface>
      </div>
    </ToolbarPrimitive.Root>
  );
}

/** While rearranging: one drag context for both surfaces, their sortable buttons portalled into place. Mounted once. */
export function RearrangeSurfaces() {
  const editing = useStore(toolLayoutStore, (s) => s.editing);
  const targets = useStore(arrangeTargets);
  if (!editing) return null;
  return (
    <LayoutDnd>
      {SURFACES.map((surface) => {
        const target = targets[surface];
        return target ? createPortal(<ArrangeSurface surface={surface} />, target, surface) : null;
      })}
    </LayoutDnd>
  );
}

