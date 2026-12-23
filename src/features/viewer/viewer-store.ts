import { createStore } from "zustand/vanilla";

import type { Calibration } from "@/core/calibration/calibration";
import type { PageScales } from "@/core/scale/detect";
import type { ContentFlags, PageInfo } from "@/workers/render-protocol";

export type ViewerStatus = "empty" | "loading" | "ready" | "error";

/** File-level failures shown inline in the canvas area (AC 6). */
export type ViewerErrorCode = "invalid-pdf" | "password-required" | "read-failed" | "render-failed";

export const VIEWER_ERROR_TEXT: Record<ViewerErrorCode, string> = {
  "invalid-pdf": "This file is not a valid PDF.",
  "password-required": "This PDF is password-protected. Remove the password in another app and open it again.",
  "read-failed": "This file could not be read. Check that it is still there and open it again.",
  "render-failed": "This drawing could not be displayed.",
};

/**
 * Navigation tools of the viewer (Story 3.2), and the measuring tools Length
 * (Story 4.1: armed for snapping; it measures from Story 4.5), Polylength (Story 4.6), Area and Count (Story 4.8),
 * Angle, Radius and Diameter (Story 4.9), Dynamic fill (Story 4.10).
 * Calibrate (Story 4.3) is the Calibrate dialog's two-point pick, never
 * chosen from the ToolRail. Markup tools arrive with the editor.
 */
export type ViewerTool =
  | "select"
  | "pan"
  | "zoom"
  | "snapshot"
  | "capture"
  | "selectarea"
  | "length"
  | "polylength"
  | "area"
  | "count"
  | "angle"
  | "radius"
  | "diameter"
  | "fill"
  | "calibrate"
  | "line"
  | "arrow"
  | "polyline"
  | "polygon"
  | "arc"
  | "rectangle"
  | "ellipse"
  | "cloud"
  | "text"
  | "callout"
  | "typewriter"
  | "note"
  | "cloudplus"
  | "textcloud"
  | "pen"
  | "highlight"
  | "image"
  | "dimension"
  | "underline"
  | "strikethrough"
  | "texthighlight"
  | "squiggly"
  | "replacetext"
  | "selecttext"
  | "edittext"
  | "inserttext"
  | "link"
  | "attachment"
  | "whiteout"
  | "whiteoutpolygon"
  | "eraser"
  | "stamp"
  | "revision"
  | "legend";

/** Stories 4.6, 4.8, 4.9, 4.10: the measuring tools (they draw markups through the editor's painter). */
export type MeasureTool = "length" | "polylength" | "area" | "count" | "angle" | "radius" | "diameter" | "fill";
const MEASURE_TOOLS: ReadonlySet<ViewerTool> = new Set<ViewerTool>(["length", "polylength", "area", "count", "angle", "radius", "diameter", "fill"]);
export function isMeasureTool(tool: ViewerTool): tool is MeasureTool {
  return MEASURE_TOOLS.has(tool);
}

/** Story 5.4: the straight-line markup tools (they draw as the measuring tools do, with no value). */
export type LineTool = "line" | "arrow" | "polyline" | "polygon" | "arc";
const LINE_TOOLS: ReadonlySet<ViewerTool> = new Set<ViewerTool>(["line", "arrow", "polyline", "polygon", "arc"]);
export function isLineTool(tool: ViewerTool): tool is LineTool {
  return LINE_TOOLS.has(tool);
}

/** Story 5.5: the box tools (a rectangle, an ellipse: two corners, clicked or dragged; 5.6: a text box too). */
export type BoxTool = "rectangle" | "ellipse" | "text" | "textcloud" | "whiteout" | "link";
export function isBoxTool(tool: ViewerTool): tool is BoxTool {
  return tool === "rectangle" || tool === "ellipse" || tool === "text" || tool === "textcloud" || tool === "whiteout" || tool === "link";
}

/** The tools whose outline closes (Area, Polygon, Cloud, Cloud+, Whiteout polygon): holding the last click closes it. */
const CLOSED_TOOLS: ReadonlySet<ViewerTool> = new Set<ViewerTool>(["area", "polygon", "cloud", "cloudplus", "whiteoutpolygon"]);
export function isClosedTool(tool: ViewerTool): boolean {
  return CLOSED_TOOLS.has(tool);
}

/** Story 5.6: the text tools (placed by points, then typed). */
export type TextTool = "text" | "callout" | "typewriter" | "note" | "cloudplus" | "textcloud";
const TEXT_TOOLS: ReadonlySet<ViewerTool> = new Set<ViewerTool>(["text", "callout", "typewriter", "note", "cloudplus", "textcloud"]);
export function isTextTool(tool: ViewerTool): tool is TextTool {
  return TEXT_TOOLS.has(tool);
}

/** Story 5.7: the freehand tools (pressed and dragged, never snapped). */
export type InkTool = "pen" | "highlight" | "eraser";
export function isInkTool(tool: ViewerTool): tool is InkTool {
  return tool === "pen" || tool === "highlight" || tool === "eraser";
}

/** Story 5.11: the tools that cover the drawing (White-out by a box or a polygon, the Eraser brush). */
export type CoverTool = "whiteout" | "whiteoutpolygon" | "eraser";
export function isCoverTool(tool: ViewerTool): tool is CoverTool {
  return tool === "whiteout" || tool === "whiteoutpolygon" || tool === "eraser";
}

/** Story 5.9: the tools that mark PDF text (a drag selects words). */
export type TextMarkTool = "underline" | "strikethrough" | "texthighlight" | "squiggly" | "replacetext" | "selecttext" | "edittext";
export function isTextMarkTool(tool: ViewerTool): tool is TextMarkTool {
  return tool === "underline" || tool === "strikethrough" || tool === "texthighlight" || tool === "squiggly" || tool === "replacetext" || tool === "selecttext" || tool === "edittext";
}

/**
 * Stories 5.4, 5.5, 5.6: the markup tools that draw by points (no value, no caption); 5.7: by a
 * stroke; 5.8: Image (one click places the picked image) and Dimension (its caption is its length).
 * Story 7.3: Stamp places the armed Tool Chest tool at each click (S: the last one).
 * Story 7.7: Revision stamp places one stamp by a click; 7.8: Legend one legend.
 */
export type MarkupTool = LineTool | BoxTool | "cloud" | TextTool | InkTool | "image" | "dimension" | TextMarkTool | CoverTool | "stamp" | "revision" | "legend" | "inserttext" | "attachment";
export function isMarkupTool(tool: ViewerTool): tool is MarkupTool {
  return (
    LINE_TOOLS.has(tool) || isBoxTool(tool) || tool === "cloud" || TEXT_TOOLS.has(tool) || isInkTool(tool) || tool === "image" || tool === "dimension" || isTextMarkTool(tool) || isCoverTool(tool) || tool === "stamp" || tool === "revision" || tool === "legend" || tool === "inserttext" || tool === "attachment"
  );
}

/** Story 5.4: the tools that draw markups by clicking points (through the editor's painter). */
export type DrawTool = MeasureTool | MarkupTool;
export function isDrawTool(tool: ViewerTool): tool is DrawTool {
  return MEASURE_TOOLS.has(tool) || isMarkupTool(tool);
}

export type ViewerTimings = {
  /** From choosing the file to the first progressive snapshot painted (ms), if any. */
  firstPartialMs: number | null;
  /** From choosing the file to the complete low-resolution frame painted (ms). */
  firstFrameMs: number | null;
};

/**
 * Document-level viewer state. Per-frame data (tiles, the view transform) lives in the
 * ViewerEngine, never here: this store changes a handful of times per document.
 */
export interface ViewerState {
  status: ViewerStatus;
  /** The file being shown (or that failed). */
  file: File | null;
  /** Unique per open of a file in a tab (a retry too): document-level effects (notices) restart on a new value. */
  openSeq: number;
  fileName: string | null;
  pageCount: number;
  /** 0-based index of the shown page. */
  pageIndex: number;
  /** Page sizes in points with /Rotate applied (the Thumbnails panel's aspect ratios). */
  pages: PageInfo[];
  /** The open document's sha256 (thumbnails are per document), once known. */
  documentId: string | null;
  /** Story 6.6: blank pages stand in for the document's PDF (documentId is a markup set's, not this file's). */
  standIn: boolean;
  /** The document tab this state belongs to (Story 3.5); null outside tabs. */
  tabId: string | null;
  /** Cleaned /PageLabels of the document (null: none worth showing). */
  pageLabels: string[] | null;
  /** Sheet numbers detected from page text, by 0-based page (null: none found). */
  sheetLabels: Record<number, string | null>;
  /** Content flags of the current page, once known. */
  content: ContentFlags | null;
  error: ViewerErrorCode | null;
  /** Tiles that failed to render and can be retried (render error state). */
  failedTiles: number;
  /** The whole shown page failed to render (a multi-page document stays open; Retry). */
  pageFailed: boolean;
  timings: ViewerTimings;
  /** Zoom in percent of actual size (100 % = 96/72 CSS px per point, like Revu), once a page is shown. */
  zoom: number | null;
  /** The in-memory tile budget could not hold the visible tiles (memory warning, AC 5). */
  memoryPressure: boolean;
  /** The active tool (kept across documents). */
  tool: ViewerTool;
  /** Counts the tools the user picked (a button or a key): picking the Line tool while it draws pipes makes it draw lines again. */
  toolPicks: number;
  /** Space or the middle button is held: pan without leaving `tool`. */
  tempPan: boolean;
  /**
   * Story 4.2: printed scales detected per 0-based page (pages not looked at
   * yet are absent). Keyed by page index: stable page ids arrive with saved
   * documents (AR8, Story 4.3 re-keys them).
   */
  pageScales: Record<number, PageScales>;
  /** Story 4.1 review S3: the shown page's snap index stopped at its segment cap (snapping covers part of it). */
  snapPartial: boolean;
  /**
   * Story 4.3: calibrations by stable page id (core/calibration pageIdOf: sha256 + page index,
   * AR8). In memory per tab until Epic 6 saves them with the markup set: they survive tab
   * switches, not reloads.
   */
  calibrations: Readonly<Record<string, Calibration>>;
  /** HintBar notices the user dismissed for this document (they stay hidden when its tab is shown again). */
  dismissedNotices: readonly string[];
}

/** The state with no drawing (a new tab starts from it). */
export const INITIAL_VIEWER_STATE: ViewerState = {
  status: "empty",
  file: null,
  openSeq: 0,
  fileName: null,
  pageCount: 0,
  pageIndex: 0,
  pages: [],
  documentId: null,
  standIn: false,
  tabId: null,
  pageLabels: null,
  sheetLabels: {},
  content: null,
  error: null,
  failedTiles: 0,
  pageFailed: false,
  timings: { firstPartialMs: null, firstFrameMs: null },
  zoom: null,
  memoryPressure: false,
  tool: "select",
  toolPicks: 0,
  tempPan: false,
  snapPartial: false,
  pageScales: {},
  calibrations: {},
  dismissedNotices: [],
};

/** The active document tab's state (Story 3.5: viewer-tabs.ts swaps it per tab). */
export const viewerStore = createStore<ViewerState>(() => INITIAL_VIEWER_STATE);

/** Selects a tool (V, Shift+V, Z, the ToolRail). */
export function setTool(tool: ViewerTool): void {
  viewerStore.setState({ tool });
}

/** The user picked `tool` by its button or key: the plain tool, whatever special use it was armed for. */
export function pickTool(tool: ViewerTool): void {
  viewerStore.setState((s) => ({ tool, toolPicks: s.toolPicks + 1 }));
}

/** The user dismissed notice `id` for the shown document (kept per tab). */
export function dismissNotice(id: string): void {
  const { dismissedNotices } = viewerStore.getState();
  if (!dismissedNotices.includes(id)) viewerStore.setState({ dismissedNotices: [...dismissedNotices, id] });
}

/** Space / middle button: temporary pan on or off. */
export function setTempPan(tempPan: boolean): void {
  if (viewerStore.getState().tempPan !== tempPan) viewerStore.setState({ tempPan });
}

/** True while a drawing is shown (navigation commands are enabled). */
export function hasDocument(s: Pick<ViewerState, "status" | "pageCount">): boolean {
  return s.pageCount > 0 && s.status !== "error";
}

/** The canvas state of UX-DR12 for the current document. */
export type CanvasState = "loading" | "ready" | "image-only" | "render-error";

export function canvasStateOf(s: Pick<ViewerState, "status" | "content" | "failedTiles" | "error">): CanvasState {
  if (s.status === "error" || s.failedTiles > 0) return "render-error";
  if (s.status !== "ready") return "loading";
  return s.content?.imageOnly ? "image-only" : "ready";
}
