// The Select tool's markup editing (Story 5.1, FR33, FR35): a click selects
// the topmost markup under the pointer (or clears the selection on empty page
// space), Shift + click adds or takes out one, a drag from empty space draws a
// marquee and Alt + drag a lasso (markups wholly inside are selected; Shift
// adds them), a drag on a markup moves it or the whole selection (one undo
// step), arrow keys nudge the selection (one undo step per hold), Delete /
// Backspace delete it (one undo step, a toast with Undo), Ctrl+A selects the
// page's markups. The measure painter delegates its Select calls here and
// paints the move preview (tools.moveDrag) and the marquee / lasso.
//
// Story 5.2: the selection's handles resize it (Shift proportional; a Select Area
// clip's corners are proportional, Shift stretches them; Alt from
// the centre), rotate it (15° steps, Shift 1°) or move one vertex; Ctrl + drag
// on a markup copies the selection (Ctrl + Shift: along 0° / 45° / 90°);
// Ctrl+C copies, Ctrl+V pastes at the pointer, Ctrl+Shift+V in place. Each is
// one undo step, previewed in place (tools.preview) while dragging.
//
// Story 5.3: selecting one member of a group selects the group; Ctrl+G groups,
// Ctrl+Shift+G ungroups; the drawing order steps (front, forward, backward,
// back); align lines the units up as the screen shows them; locked markups
// can be selected, copied and reordered but not moved, edited or deleted (the
// cursor and a note say so). A right-click opens the context menu
// (tools.menu, markup-context-menu.tsx).

import { toast } from "@/components/ui/toast-store";
import { invertOp, removeMarkupsOp, reorderMarkupsOp, type DocOp } from "@/core/commands/ops";
import { pageIdOf } from "@/core/calibration/calibration";
import { uuidv7 } from "@/core/ids/uuid";
import { markupBounds, rectOf, translateMarkup, type Point, type Rect } from "@/core/markup/geometry";
import { alignOffsets, lineUpOffsets, stepOrder, unitsOf, withGroups, withPageOrder, wouldStack, type LineUp, type OrderStep } from "@/core/markup/arrange";
import { MarkupIndex } from "@/core/markup/markup-index";
import {
  constrain45,
  copiesOf,
  resizeOf,
  rotateAbout,
  rotateVector,
  rotationOf,
  scaleAbout,
  setVertex,
  transformMarkup,
  type HandleAt,
} from "@/core/markup/transform";
import { selfIntersects } from "@/core/measure/area";
import type { Markup } from "@/core/schema/markup";
import { headCentre, isHead, type HeadMarkup } from "@/core/sprinkler/heads";
import { isPipe, ontoPipeDelta, pipeEffects, pipeHeadIds } from "@/core/sprinkler/pipes";
import { attachedWalls, isWallDimension, withWallEnd, type WallDimension } from "@/core/sprinkler/wall-dimensions";
import { LOCKED_CURSOR, notifyMarkups, type LayerView, type SelectContext, type SelectionKey } from "@/features/viewer";

import { revealFlag, ruleMarkerAt } from "./rule-markers";
import { editorStore, isLocked, isShown, markupsOf, setCaptionDrag, setMarkupMenu, setMoveDrag, setPreview, setSelection } from "./editor-store";
import { boxOf, handleAt, handlesOf } from "./handles";
import { executeOp, undoActive } from "./undo-store";
import { paintFormat } from "./properties";
import { scaleOfPage } from "./page-scale";
import { headDimensionsStore, wallShown } from "./head-dimensions";
import { draggedTo, figureAt, keepFigure } from "./site-dimensions";
import { wallStopsOf } from "./wall-dimensions";

/** A press that moves less than this (CSS px) is a click. */
export const CLICK_PX = 3;
/** A lasso adds a point once the pointer has moved this far (CSS px). */
const LASSO_STEP_PX = 2;

export const MOVE_MARKUP = "Move markup";
export const MOVE_MARKUPS = "Move markups";
export const DELETE_MARKUP = "Delete markup";
export const DELETE_MARKUPS = "Delete markups";
export const RESTORE_MARKUPS = "Restore markups";
export const RESIZE_MARKUP = "Resize markup";
export const RESIZE_MARKUPS = "Resize markups";
export const ROTATE_MARKUP = "Rotate markup";
export const ROTATE_MARKUPS = "Rotate markups";
export const MOVE_VERTEX = "Move vertex";
export const ADD_VERTEX = "Add vertex";
export const DELETE_VERTEX = "Delete vertex";
export const CROSSING_AREA_DELETE = "Without that vertex the area would cross itself, so it stays.";
export const CROSSING_ZONE_DELETE = "Without that vertex the room would cross itself, so it stays.";
/** Founder 2026-12-23: a wall distance's end put onto another line. */
export const MOVE_WALL_END = "Move wall end";
/** The end stops at a line this near the pointer (CSS px). */
const WALL_STOP_PX = 10;
export const COPY_MARKUP = "Copy markup";
export const COPY_MARKUPS = "Copy markups";
export const PASTE_MARKUP = "Paste markup";
export const PASTE_MARKUPS = "Paste markups";
export const CROSSING_AREA = "The area would cross itself, so the vertex went back.";
export const CROSSING_ZONE = "The room would cross itself, so the vertex went back.";
export const GROUP_MARKUPS = "Group markups";
export const UNGROUP_MARKUPS = "Ungroup markups";
export const ALIGN_MARKUPS = "Align markups";
export const LINE_UP_HEADS = "Line up heads";
export const LOCK_MARKUP = "Lock markup";
export const LOCK_MARKUPS = "Lock markups";
export const UNLOCK_MARKUP = "Unlock markup";
export const UNLOCK_MARKUPS = "Unlock markups";
export const ORDER_LABEL: Readonly<Record<OrderStep, string>> = {
  front: "Bring to front",
  forward: "Bring forward",
  backward: "Send backward",
  back: "Send to back",
};
export const LOCKED_NOTE = "Locked markups can't be moved, edited or deleted. Right-click to unlock.";
/** A note about locked markups shows at most this often (ms; a held key or a drag would repeat it). */
const LOCKED_NOTE_MS = 3000;

/** Story 5.2: rotation steps in degrees (Shift: fine). */
const ROTATE_STEP = 15;
const ROTATE_FINE_STEP = 1;

/** Story 5.2: what a handle drag or a copy works on: the markups as they were, their box, and the copies' ids. */
type Edit =
  | { kind: "resize"; at: HandleAt; box: Rect; before: Markup[] }
  | { kind: "rotate"; box: Rect; before: Markup[] }
  /** `stops`: a wall distance's end stops at these lines (founder 2026-12-23). */
  | { kind: "vertex"; index: number; before: Markup[]; stops?: readonly number[] }
  /** Founder 2026-12-02: a vertex added after `index`, from the middle of its edge. */
  | { kind: "insert"; index: number; before: Markup[] }
  | { kind: "copy"; before: Markup[]; ids: string[] };

type Gesture = {
  at: SelectContext;
  start: Point;
  /** The markup pressed on (geometry or caption); null on empty space. */
  hit: Markup | null;
  /** `locked`: a drag on locked markups only (Story 5.3: nothing moves). `figure`: a site dimension's figure being dragged. */
  kind: "press" | "move" | "marquee" | "lasso" | "edit" | "locked" | "figure";
  /** Founder 2026-12-30: the site dimension whose figure was pressed on: a drag moves the figure, a click is as if it were not there. */
  figure?: NonNullable<ReturnType<typeof figureAt>>;
  /** The marquee's far corner, or the lasso's loop (user space). */
  points: Point[];
  moved: boolean;
  edit?: Edit;
};

/** Story 5.2: the app's own clipboard (D4: per browser tab), the markups as copied. */
let clipboard: readonly Markup[] = [];

let gesture: Gesture | null = null;
let cached: { markups: readonly Markup[]; layers: unknown; dimensions: unknown; pageId: string; userUnit: number; index: MarkupIndex } | null = null;

/** The page's markups in an R-tree, built again only when the document's markups change. */
function indexOf(documentId: string, pageIndex: number, userUnit: number): MarkupIndex {
  const state = editorStore.getState();
  const all = markupsOf(state, documentId);
  const layers = state.doc.layers[documentId];
  const dimensions = headDimensionsStore.getState();
  const pageId = pageIdOf(documentId, pageIndex);
  if (!cached || cached.markups !== all || cached.layers !== layers || cached.dimensions !== dimensions || cached.pageId !== pageId || cached.userUnit !== userUnit) {
    // Story 5.12: a hidden layer's markups are not picked; nor is a wall distance switched off.
    cached = { markups: all, layers, dimensions, pageId, userUnit, index: new MarkupIndex(all.filter((m) => m.pageId === pageId && isShown(m, state) && wallShown(m)), userUnit) };
  }
  return cached.index;
}

type CaptionAt = (view: LayerView, device: Point) => string | null;

/** What is drawn from point to point: on a head's symbol the head is what is picked, not the line that ends there. */
const LINES: ReadonlySet<Markup["type"]> = new Set<Markup["type"]>(["line", "arrow", "polyline", "arc", "length", "polylength", "dimension", "angle", "radius", "diameter"]);

const inside = (r: Rect, p: Point) => p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;

/** The markup at the pointer: a caption first (it sits over its markup), then the geometry. */
function hitAt(point: Point, at: SelectContext, captionAt: CaptionAt): Markup | null {
  const index = indexOf(at.documentId, at.pageIndex, at.view.userUnit);
  const caption = captionAt(at.view, at.device);
  const named = caption ? index.markups.find((m) => m.id === caption) : undefined;
  const hit = named ?? index.hit(point, at.tolerance);
  // A wall distance starts at its head's centre, and so does a length measured from a head (founder
  // 2026-12-30): on the head's symbol it is the head that is picked.
  if (hit && (isWallDimension(hit) || (!named && LINES.has(hit.type)))) return index.markups.findLast((m) => isHead(m) && inside(markupBounds(m), point)) ?? hit;
  return hit;
}

/** The head a press at `point` picks, or null (the Head tool: a press on a head selects or drags it). */
export function headPickedAt(point: Point, at: SelectContext, captionAt: CaptionAt): HeadMarkup | null {
  const hit = hitAt(point, at, captionAt);
  return hit && isHead(hit) ? hit : null;
}

/** How near a site dimension's figure picks it, and how near the middle of its line it stays there (CSS px). */
const FIGURE_SLOP_PX = 2;
const FIGURE_SNAP_PX = 8;

/** Founder 2026-12-30 (as in Bluebeam): the site dimension whose figure a drag from `point` moves. Not on a head: that is what is dragged there. */
function figurePressed(point: Point, at: SelectContext, hit: Markup | null): Gesture["figure"] {
  if (at.alt || at.ctrl || (hit && isHead(hit))) return undefined;
  return figureAt(point, at.documentId, at.pageIndex, FIGURE_SLOP_PX * at.px) ?? undefined;
}

/** The figure of `g` as dragged to `point`: shown there. */
function dragFigure(g: Gesture, figure: NonNullable<Gesture["figure"]>, point: Point): Point {
  const to = draggedTo(figure, { x: point.x - g.start.x, y: point.y - g.start.y }, FIGURE_SNAP_PX * g.at.px);
  const from = figure.markup.captionOffset ?? { x: 0, y: 0 };
  setCaptionDrag({ id: figure.markup.id, documentId: g.at.documentId, delta: { x: to.x - from.x, y: to.y - from.y } });
  return to;
}

/** The selected markups on the context's page, as stored, in drawing order. */
function selectedOnPage(at: { documentId: string; pageIndex: number }): Markup[] {
  const ids = new Set(editorStore.getState().selection.ids);
  const pageId = pageIdOf(at.documentId, at.pageIndex);
  return markupsOf(editorStore.getState(), at.documentId).filter((m) => ids.has(m.id) && m.pageId === pageId);
}

/** Story 5.3: the selected markups that may change (not locked). */
function editableOnPage(at: { documentId: string; pageIndex: number }): Markup[] {
  return selectedOnPage(at).filter((m) => !isLocked(m));
}

/** Story 5.3: `ids` with the rest of their groups on the page. */
function grouped(at: { documentId: string; pageIndex: number }, ids: readonly string[]): string[] {
  const pageId = pageIdOf(at.documentId, at.pageIndex);
  return withGroups(
    markupsOf(editorStore.getState(), at.documentId).filter((m) => m.pageId === pageId),
    ids,
  );
}

/** `markups` and the heads on the pipes among them, in drawing order: a pipe and its heads act as one (founder 2026-12-22). */
function withPipeHeads(at: { documentId: string }, markups: Markup[]): Markup[] {
  if (!markups.some(isPipe)) return markups;
  const all = markupsOf(editorStore.getState(), at.documentId);
  const ids = markups.map((m) => m.id);
  const wanted = new Set([...ids, ...pipeHeadIds(ids, all, scaleOfPage)]);
  return all.filter((m) => wanted.has(m.id));
}

/** `markups` without the wall distances that are a head's: they follow it, the wall stays (founder 2026-12-23). */
function withoutWalls(at: { documentId: string }, markups: Markup[]): Markup[] {
  if (!markups.some(isWallDimension)) return markups;
  const attached = attachedWalls(markupsOf(editorStore.getState(), at.documentId), scaleOfPage);
  return markups.filter((m) => !attached.has(m.id));
}

/** The markups a move takes along: the selected ones that may change, with their pipes' heads. */
function movingIds(at: { documentId: string; pageIndex: number }): string[] {
  return withoutWalls(at, withPipeHeads(at, editableOnPage(at)))
    .filter((m) => !isLocked(m))
    .map((m) => m.id);
}

/** What copying `markups` copies: with their pipes' heads, without wall distances (a copy has walls of its own) unless there is nothing else. */
function copied(at: { documentId: string }, markups: Markup[]): Markup[] {
  const kept = withoutWalls(at, withPipeHeads(at, markups));
  return kept.length > 0 ? kept : markups;
}

/** The edit that drags the wall end of the wall distance `m`. */
function wallEdit(m: WallDimension, at: SelectContext): Edit {
  return { kind: "vertex", index: 1, before: [m], stops: wallStopsOf(m, at.pageIndex) };
}

/** A drag by `d`: heads dragged by one of them go onto a pipe within its reach (founder 2026-12-22). */
function dragDelta(g: Gesture, d: Point): Point {
  if (!g.hit || !isHead(g.hit) || g.at.ctrl) return d;
  const moving = editableOnPage(g.at);
  const scale = scaleOfPage(g.hit.pageId);
  if (!scale || moving.some((m) => !isHead(m))) return d;
  const pipes = markupsOf(editorStore.getState(), g.at.documentId).filter(isPipe).filter((p) => p.pageId === g.hit!.pageId && isShown(p));
  return pipes.length > 0 ? ontoPipeDelta(headCentre(g.hit), d, pipes, scale) : d;
}

let lockedNoteAt = -Infinity;

/** Story 5.3 (UX: locked markups never fail silently): says why nothing changed, not too often. */
export function lockedNote(): void {
  const now = Date.now();
  if (now - lockedNoteAt < LOCKED_NOTE_MS) return;
  lockedNoteAt = now;
  toast({ title: LOCKED_NOTE, variant: "info" });
}

/** Story 5.1 / 5.2: the Select cursor at the pointer: a handle's, `move` over a markup (5.3: not-allowed when locked), else null. */
/** Whether a Select press, drag or handle edit is under way. */
export function selectGestureActive(): boolean {
  return gesture !== null;
}

/** The cursor of the selection's handle at the pointer (a placed tool's, while Stamp is armed); null: none there. */
export function handleCursorAt(at: SelectContext): string | null {
  return handleAt(handlesOf(editableOnPage(at), at.view), at.device, at.view.dpr)?.cursor ?? null;
}

export function selectCursorAt(point: Point, at: SelectContext, captionAt: CaptionAt): string | null {
  // Story 9.11: a rule-break marker is a button.
  if (ruleMarkerAt(at.device, at, at.view.dpr)) return "pointer";
  const handle = handleAt(handlesOf(editableOnPage(at), at.view), at.device, at.view.dpr);
  if (handle) return handle.cursor;
  const hit = hitAt(point, at, captionAt);
  const figure = figurePressed(point, at, hit);
  if (figure) return figure.key === null && isLocked(figure.markup) ? LOCKED_CURSOR : "move";
  if (!hit) return null;
  if (at.ctrl) return "copy";
  return isLocked(hit) ? LOCKED_CURSOR : "move";
}

/** Founder 2026-11-30: a selection of pasted parts of the sheet (Select Area clips) resizes evenly from a corner. */
export function keepsAspect(markups: readonly Markup[]): boolean {
  return markups.length > 0 && markups.every((m) => m.type === "image" && m.pdf !== undefined);
}

/** Story 5.2: the markups of an edit as they would be with the pointer at `point`. */
function edited(e: Edit, g: Gesture, point: Point): Markup[] {
  const d = { x: point.x - g.start.x, y: point.y - g.start.y };
  switch (e.kind) {
    case "resize": {
      // The handle follows the pointer from where it was pressed (it sits outside the box).
      const from = { x: e.box.x + e.at.u * e.box.width + d.x, y: e.box.y + e.at.v * e.box.height + d.y };
      // Select Area clips keep their aspect at a corner (Shift stretches them); an edge, and the rest, stretch (Shift keeps it).
      const corner = e.at.u !== 0.5 && e.at.v !== 0.5;
      const proportional = corner && keepsAspect(e.before) ? !g.at.shift : g.at.shift;
      const { anchor, sx, sy } = resizeOf(e.box, e.at, from, proportional, g.at.alt);
      return e.before.map((m) => transformMarkup(m, scaleAbout(anchor, sx, sy)));
    }
    case "rotate": {
      const centre = { x: e.box.x + e.box.width / 2, y: e.box.y + e.box.height / 2 };
      const a = rotationOf(centre, g.start, point, g.at.shift ? ROTATE_FINE_STEP : ROTATE_STEP);
      return e.before.map((m) => transformMarkup(m, rotateAbout(centre, a), rotateVector(a)));
    }
    case "vertex": {
      const [m] = e.before;
      const v = m.points[e.index];
      const scale = isWallDimension(m) ? scaleOfPage(m.pageId) : null;
      // A wall distance's end stays on its line and stops at the drawing's lines.
      if (isWallDimension(m) && scale) return [withWallEnd(m, { x: v.x + d.x, y: v.y + d.y }, e.stops ?? [], WALL_STOP_PX * g.at.px * scale.x, scale)];
      return [setVertex(m, e.index, { x: v.x + d.x, y: v.y + d.y })];
    }
    case "insert": {
      const [m] = e.before;
      const a = m.points[e.index];
      const b = m.points[(e.index + 1) % m.points.length];
      const p = { x: (a.x + b.x) / 2 + d.x, y: (a.y + b.y) / 2 + d.y };
      return [{ ...m, points: [...m.points.slice(0, e.index + 1), p, ...m.points.slice(e.index + 1)] } as Markup];
    }
    case "copy": {
      const move = g.at.shift ? constrain45(d) : d;
      let i = 0;
      return copiesOf(e.before, move, pageIdOf(g.at.documentId, g.at.pageIndex), () => e.ids[i++], new Date().toISOString());
    }
  }
}

function showEdit(e: Edit, g: Gesture, point: Point): void {
  const after = edited(e, g, point);
  if (e.kind === "copy") setPreview({ documentId: g.at.documentId, changed: {}, added: after });
  else {
    // A pipe's heads follow its edit, come up on its new length or go with what is cut off.
    const all = e.before.some(isPipe) ? markupsOf(editorStore.getState(), g.at.documentId) : [];
    const { after: changed, added, dropped } = pipeEffects(e.before, after, all, scaleOfPage);
    setPreview({ documentId: g.at.documentId, changed: Object.fromEntries(changed.map((m) => [m.id, m])), added, removed: dropped.map((h) => h.id) });
  }
}

/** Story 5.2: keeps an edit as one undo step (an area edited into a crossing outline goes back, D6). */
function commitEdit(e: Edit, g: Gesture, point: Point): void {
  setPreview(null);
  const after = edited(e, g, point);
  const many = e.before.length > 1;
  const documentId = g.at.documentId;
  if (e.kind === "copy") {
    executeOp({ kind: "markups.add", documentId, markups: after }, many ? COPY_MARKUPS : COPY_MARKUP);
    setSelection([]); // Founder 2026-12-05: what was just placed is not selected: a click on it shows its outline and handles.
    return;
  }
  if ((e.kind === "vertex" || e.kind === "insert") && (after[0].type === "area" || after[0].type === "zone") && selfIntersects(after[0].points)) {
    toast({ title: after[0].type === "zone" ? CROSSING_ZONE : CROSSING_AREA, variant: "info" });
    return;
  }
  const label = isWallDimension(e.before[0]) && e.kind === "vertex" ? MOVE_WALL_END : e.kind === "insert" ? ADD_VERTEX : e.kind === "vertex" ? MOVE_VERTEX : e.kind === "resize" ? (many ? RESIZE_MARKUPS : RESIZE_MARKUP) : many ? ROTATE_MARKUPS : ROTATE_MARKUP;
  executeOp({ kind: "markups.update", documentId, before: e.before, after }, label);
}

/** The selection with `ids` added (`add`) or replacing it, in selection order. */
function select(ids: readonly string[], add: boolean): void {
  const { ids: current, picked } = editorStore.getState().selection;
  if (!add || current.length === 0) return void setSelection(ids);
  setSelection([...current, ...ids.filter((id) => !current.includes(id))], picked);
}

/** Adds or takes out `ids` (a markup and the rest of its group, Story 5.3) together. */
function toggle(ids: readonly string[]): void {
  const { ids: current, picked } = editorStore.getState().selection;
  const out = new Set(ids);
  const next = current.includes(ids[0]) ? current.filter((x) => !out.has(x)) : [...current, ...ids.filter((x) => !current.includes(x))];
  setSelection(next, next.length === 1 || (next.length > 1 && current.length > 0 && picked));
}

/** Shift + click on a caption (a caption drag that did not move): adds or takes out its markup (5.3: its group). */
export function toggleSelected(id: string): void {
  const state = editorStore.getState();
  const documentId = state.view.documentId;
  const all = markupsOf(state, documentId);
  const m = all.find((x) => x.id === id);
  toggle(m ? withGroups(all.filter((x) => x.pageId === m.pageId), [id]) : [id]);
}

/** Keeps the move in progress as one undo step; nothing when it did not move. */
function commitMove(): boolean {
  const drag = editorStore.getState().tools.moveDrag;
  setMoveDrag(null);
  if (!drag || (drag.delta.x === 0 && drag.delta.y === 0)) return false;
  const ids = new Set(drag.ids);
  const before = markupsOf(editorStore.getState(), drag.documentId).filter((m) => ids.has(m.id));
  if (before.length === 0) return false;
  const after = before.map((m) => translateMarkup(m, drag.delta));
  executeOp({ kind: "markups.update", documentId: drag.documentId, before, after }, before.length === 1 ? MOVE_MARKUP : MOVE_MARKUPS);
  return true;
}

/** Story 5.1: a Select press, drag, release or cancel at `point` (user space). */
export function selectGesture(phase: "start" | "move" | "end" | "cancel", point: Point, at: SelectContext, captionAt: CaptionAt): void {
  if (phase === "start") {
    // A nudge still held is kept before anything else.
    commitMove();
    // Story 9.11: a rule-break marker (drawn over everything) shows its break.
    const marker = ruleMarkerAt(at.device, at, at.view.dpr);
    if (marker) {
      revealFlag(marker);
      return;
    }
    // Story 5.2: a handle of the selection (5.3: of its markups that are not locked).
    const selected = editableOnPage(at);
    const handles = handlesOf(selected, at.view);
    const handle = handleAt(handles, at.device, at.view.dpr);
    // What a resize or a turn of several markups changes.
    const changing = selected.length > 1 ? withoutWalls(at, selected) : selected;
    if (handle && handles) {
      const edit: Edit =
        handle.kind === "resize"
          ? { kind: "resize", at: handle.at, box: handles.box, before: changing }
          : handle.kind === "rotate"
            ? { kind: "rotate", box: handles.box, before: changing }
            : handle.kind === "insert"
              ? { kind: "insert", index: handle.index, before: selected }
              : isWallDimension(selected[0])
                ? wallEdit(selected[0], at)
                : { kind: "vertex", index: handle.index, before: selected };
      gesture = { at, start: point, hit: null, kind: "edit", points: [point], moved: false, edit };
      return;
    }
    const hit = at.alt ? null : hitAt(point, at, captionAt);
    // Story 5.10: with the format painter out, a press on a markup applies the format (and ends there).
    if (paintFormat(hit, at.documentId)) return;
    gesture = { at, start: point, hit, kind: at.alt ? "lasso" : hit ? "press" : "marquee", points: [point], moved: false, figure: figurePressed(point, at, hit) };
    return;
  }
  const g = gesture;
  if (!g) return;
  if (phase === "cancel") {
    gesture = null;
    setMoveDrag(null);
    setPreview(null);
    if (g.kind === "figure") setCaptionDrag(null);
    notifyMarkups({ activeOnly: true });
    return;
  }
  const px = g.at.px;
  if (!g.moved && Math.hypot(point.x - g.start.x, point.y - g.start.y) >= CLICK_PX * px) g.moved = true;
  if (phase === "move") {
    if (!g.moved) return;
    if (g.figure) {
      // A locked wall distance keeps its figure too, as other measurements do (Story 5.3).
      if (g.kind !== "figure" && g.figure.key === null && isLocked(g.figure.markup)) {
        lockedNote();
        g.kind = "locked";
        g.figure = undefined;
        return;
      }
      g.kind = "figure";
      dragFigure(g, g.figure, point);
      return;
    }
    if (g.kind === "press" && g.hit && g.at.ctrl) {
      // Story 5.2: Ctrl + drag copies the selection (a markup not selected is selected first).
      const selected = editorStore.getState().selection.ids;
      if (!selected.includes(g.hit.id)) setSelection(grouped(g.at, [g.hit.id]));
      const before = copied(g.at, selectedOnPage(g.at));
      g.kind = "edit";
      g.edit = { kind: "copy", before, ids: before.map(() => uuidv7()) };
    } else if (g.kind === "press" && g.hit && !g.at.shift) {
      // A markup not selected is selected first; a selected one moves the whole selection.
      const selected = editorStore.getState().selection.ids;
      const ids = selected.includes(g.hit.id) ? selected : grouped(g.at, [g.hit.id]);
      setSelection(ids);
      // Story 5.3: locked markups stay; a drag from a locked one (its cursor says so, review R2)
      // or with nothing else to move only says so.
      if (isLocked(g.hit) || editableOnPage(g.at).length === 0) {
        lockedNote();
        g.kind = "locked";
      } else if (isWallDimension(g.hit) && ids.length === 1) {
        // Founder 2026-12-23: a wall distance pulled anywhere along it moves its wall end; its head keeps the other.
        g.kind = "edit";
        g.edit = wallEdit(g.hit, g.at);
      } else g.kind = "move";
    }
    if (g.kind === "move") setMoveDrag({ ids: movingIds(g.at), documentId: g.at.documentId, delta: dragDelta(g, { x: point.x - g.start.x, y: point.y - g.start.y }) });
    else if (g.kind === "edit" && g.edit) showEdit(g.edit, g, point);
    else if (g.kind === "marquee") g.points = [point];
    else if (g.kind === "lasso") {
      const last = g.points[g.points.length - 1];
      if (Math.hypot(point.x - last.x, point.y - last.y) >= LASSO_STEP_PX * px) g.points.push(point);
    }
    if (g.kind === "marquee" || g.kind === "lasso") notifyMarkups({ activeOnly: true });
    return;
  }
  // End.
  gesture = null;
  const index = indexOf(g.at.documentId, g.at.pageIndex, g.at.view.userUnit);
  if (g.figure && g.moved) {
    const to = dragFigure(g, g.figure, point);
    setCaptionDrag(null);
    keepFigure(g.figure, to, g.at.documentId);
  } else if (g.kind === "move") {
    setMoveDrag({ ids: movingIds(g.at), documentId: g.at.documentId, delta: dragDelta(g, { x: point.x - g.start.x, y: point.y - g.start.y }) });
    commitMove();
  } else if (g.kind === "edit") {
    // A handle pressed without moving does nothing (an edge's middle: adds the vertex there).
    setPreview(null);
    if (g.edit && (g.moved || g.edit.kind === "insert")) commitEdit(g.edit, g, g.moved ? point : g.start);
  } else if (g.kind === "press" && g.hit) {
    if (g.at.shift) toggle(grouped(g.at, [g.hit.id]));
    else setSelection(grouped(g.at, [g.hit.id]));
  } else if (!g.moved) {
    // A click on empty space (also an Alt + click).
    if (!g.at.shift) setSelection([]);
  } else if (g.kind === "marquee") {
    select(
      grouped(
        g.at,
        index.inRect(rectOf(g.start, point)).map((m) => m.id),
      ),
      g.at.shift,
    );
  } else if (g.kind === "lasso") {
    select(
      grouped(
        g.at,
        index.inLoop([...g.points, point]).map((m) => m.id),
      ),
      g.at.shift,
    );
  }
  notifyMarkups({ activeOnly: true });
}

/** Story 5.1: the selection keys on the shown page; true when one acted. */
export function selectionKey(key: SelectionKey, at: { documentId: string; pageIndex: number; view?: LayerView }): boolean {
  const state = editorStore.getState();
  const markups = markupsOf(state, at.documentId);
  const present = new Set(markups.map((m) => m.id));
  const ids = state.selection.ids.filter((id) => present.has(id));
  switch (key.kind) {
    case "all": {
      const pageId = pageIdOf(at.documentId, at.pageIndex);
      setSelection(markups.filter((m) => m.pageId === pageId && isShown(m) && wallShown(m)).map((m) => m.id));
      return true;
    }
    case "nudge-end":
      return commitMove();
    case "nudge": {
      if (ids.length === 0 || gesture) return false;
      // Story 5.3: locked markups stay.
      const free = movingIds(at);
      if (free.length === 0) {
        if (editableOnPage(at).length === 0) lockedNote();
        return true;
      }
      const drag = state.tools.moveDrag;
      const delta = drag && drag.documentId === at.documentId ? drag.delta : { x: 0, y: 0 };
      setMoveDrag({ ids: free, documentId: at.documentId, delta: { x: delta.x + key.dx, y: delta.y + key.dy } });
      return true;
    }
    case "copy": {
      if (ids.length === 0) return false;
      const wanted = new Set(ids);
      clipboard = copied(
        at,
        markups.filter((m) => wanted.has(m.id)),
      );
      return true;
    }
    case "paste": {
      if (clipboard.length === 0 || gesture) return false;
      commitMove();
      // D5: centred at the pointer; in place: the same coordinates.
      const box = boxOf(clipboard);
      const d = key.inPlace ? { x: 0, y: 0 } : { x: key.at.x - (box.x + box.width / 2), y: key.at.y - (box.y + box.height / 2) };
      const copies = copiesOf(clipboard, d, pageIdOf(at.documentId, at.pageIndex), uuidv7, new Date().toISOString());
      executeOp({ kind: "markups.add", documentId: at.documentId, markups: copies }, copies.length === 1 ? PASTE_MARKUP : PASTE_MARKUPS);
      setSelection([]); // Founder 2026-12-05: what was just placed is not selected: a click on it shows its outline and handles.
      return true;
    }
    case "delete": {
      if (ids.length === 0 || gesture) return false;
      commitMove();
      // Story 5.3: locked markups are kept (and the toast says so).
      const locked = new Set(markups.filter((m) => isLocked(m)).map((m) => m.id));
      const chosen = ids.filter((id) => !locked.has(id));
      const free = [...chosen, ...pipeHeadIds(chosen, markups, scaleOfPage).filter((id) => !locked.has(id))];
      const kept = ids.length - chosen.length;
      if (free.length === 0) {
        lockedNote();
        return true;
      }
      const op = removeMarkupsOp(at.documentId, markupsOf(editorStore.getState(), at.documentId), free);
      if (!op) return false;
      executeOp(op, free.length === 1 ? DELETE_MARKUP : DELETE_MARKUPS);
      // UX-DR32: an undoable delete does not confirm; the toast offers Undo.
      const undo = undoDelete(op);
      const title = `Deleted ${free.length} ${free.length === 1 ? "markup" : "markups"}${kept > 0 ? `, kept ${kept} locked` : ""}`;
      toast({ title, action: { label: "Undo", onAction: undo } });
      return true;
    }
    case "group":
    case "ungroup":
    case "lock":
    case "order":
    case "align":
      if (gesture) return false;
      commitMove();
      return arrange(key, at);
    case "line-up":
      if (gesture) return false;
      commitMove();
      return lineUpHeads(key.line, at);
  }
}

/** The selected heads on the page in selection order, when nothing but heads is selected (their wall distances aside); else none. */
function onlyHeads(at: { documentId: string; pageIndex: number }): HeadMarkup[] {
  const selected = withoutWalls(at, selectedOnPage(at));
  if (!selected.every(isHead)) return [];
  const byId = new Map(selected.map((h) => [h.id, h]));
  return editorStore.getState().selection.ids.flatMap((id) => byId.get(id) ?? []);
}

/** The heads' centres on the screen, how far each moves to line up, and whether that puts one on another. */
function lineUpOf(heads: readonly HeadMarkup[], line: LineUp, view?: LayerView): { offsets: Point[]; stacks: boolean } {
  const boxes = heads.map((h) => screenBox(boxOf([h]), view));
  const centres = boxes.map((b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 }));
  const offsets = lineUpOffsets(centres, line, !!editorStore.getState().selection.picked, heads.map((h) => isLocked(h)));
  return { offsets, stacks: wouldStack(centres, offsets, Math.min(...boxes.map((b) => b.width))) };
}

/**
 * Founder 2026-12-30: what lining up the selected heads can do; null: not two heads or more, or
 * something else is selected too. A line that would put a head on another is not offered.
 */
export function lineUpChoices(at: { documentId: string; pageIndex: number; view?: LayerView }): Record<LineUp, boolean> | null {
  const heads = onlyHeads(at);
  if (heads.length < 2) return null;
  return { row: !lineUpOf(heads, "row", at.view).stacks, column: !lineUpOf(heads, "column", at.view).stacks };
}

/** Founder 2026-12-30: moves the selected heads into a straight row or column with the first of them, one undo step. */
function lineUpHeads(line: LineUp, at: { documentId: string; pageIndex: number; view?: LayerView }): boolean {
  const heads = onlyHeads(at);
  if (heads.length < 2) return false;
  if (heads.every((h) => isLocked(h))) {
    lockedNote();
    return true;
  }
  const { offsets, stacks } = lineUpOf(heads, line, at.view);
  if (stacks) return false;
  const moves = heads.map((h, i) => ({ h, d: userVector(offsets[i], at.view) })).filter(({ d }) => Math.hypot(d.x, d.y) > 1e-9);
  if (moves.length === 0) return false;
  executeOp({ kind: "markups.update", documentId: at.documentId, before: moves.map(({ h }) => h), after: moves.map(({ h, d }) => translateMarkup(h, d)) }, LINE_UP_HEADS);
  return true;
}

type ArrangeKey = Extract<SelectionKey, { kind: "group" | "ungroup" | "lock" | "order" | "align" }>;

/** Story 5.3: group, ungroup, lock / unlock, the drawing order and align, each one undo step; false when nothing changed. */
function arrange(key: ArrangeKey, at: { documentId: string; pageIndex: number; view?: LayerView }): boolean {
  const documentId = at.documentId;
  const selected = key.kind === "align" ? withoutWalls(at, selectedOnPage(at)) : selectedOnPage(at);
  const update = (before: Markup[], after: Markup[], label: string) => {
    if (before.length === 0) return false;
    executeOp({ kind: "markups.update", documentId, before, after }, label);
    return true;
  };
  switch (key.kind) {
    case "group": {
      // D1: groups do not nest; one group already: nothing.
      const one = selected.length > 0 && selected.every((m) => m.groupId && m.groupId === selected[0].groupId);
      if (selected.length < 2 || one) return false;
      const groupId = uuidv7();
      return update(
        selected,
        selected.map((m) => ({ ...m, groupId })),
        GROUP_MARKUPS,
      );
    }
    case "ungroup": {
      const before = selected.filter((m) => m.groupId);
      return update(before, before.map(withoutGroup), UNGROUP_MARKUPS);
    }
    case "lock": {
      const before = selected.filter((m) => !!m.locked !== key.locked);
      const after = before.map((m) => (key.locked ? { ...m, locked: true } : withoutLock(m)));
      const many = before.length > 1;
      return update(before, after, key.locked ? (many ? LOCK_MARKUPS : LOCK_MARKUP) : many ? UNLOCK_MARKUPS : UNLOCK_MARKUP);
    }
    case "order": {
      if (selected.length === 0) return false;
      const all = markupsOf(editorStore.getState(), documentId);
      const pageId = pageIdOf(documentId, at.pageIndex);
      const page = all.filter((m) => m.pageId === pageId).map((m) => m.id);
      const order = withPageOrder(all, pageId, stepOrder(page, new Set(selected.map((m) => m.id)), key.step));
      const op = reorderMarkupsOp(documentId, all, order);
      if (!op) return false;
      executeOp(op, ORDER_LABEL[key.step]);
      return true;
    }
    case "align": {
      const units = unitsOf(selected);
      if (units.length < 2) return false;
      const offsets = alignOffsets(
        units.map((u) => screenBox(boxOf(u), at.view)),
        key.to,
        units.map((u) => u.some((m) => isLocked(m))),
      );
      const before: Markup[] = [];
      const after: Markup[] = [];
      units.forEach((u, i) => {
        const d = userVector(offsets[i], at.view);
        if (Math.abs(d.x) < 1e-9 && Math.abs(d.y) < 1e-9) return;
        for (const m of u) {
          before.push(m);
          after.push(translateMarkup(m, d));
        }
      });
      return update(before, after, ALIGN_MARKUPS);
    }
  }
}

function withoutGroup(m: Markup): Markup {
  const next = { ...m };
  delete next.groupId;
  return next;
}

function withoutLock(m: Markup): Markup {
  const next = { ...m };
  delete next.locked;
  return next;
}

/** Story 5.3: a user-space box as the screen shows it (device px, y down); without a view, user space flipped. */
function screenBox(b: Rect, view?: LayerView): Rect {
  if (!view) return { x: b.x, y: -(b.y + b.height), width: b.width, height: b.height };
  const ps = [
    { x: b.x, y: b.y },
    { x: b.x + b.width, y: b.y },
    { x: b.x, y: b.y + b.height },
    { x: b.x + b.width, y: b.y + b.height },
  ].map((p) => view.toDevice(p));
  const xs = ps.map((p) => p.x);
  const ys = ps.map((p) => p.y);
  return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}

/** Story 5.3: a screen (device px) move in user space (the inverse of the view's linear part). */
function userVector(d: Point, view?: LayerView): Point {
  if (!view) return { x: d.x, y: -d.y };
  const o = view.toDevice({ x: 0, y: 0 });
  const ex = view.toDevice({ x: 1, y: 0 });
  const ey = view.toDevice({ x: 0, y: 1 });
  const a = ex.x - o.x;
  const b = ey.x - o.x;
  const c = ex.y - o.y;
  const e = ey.y - o.y;
  const det = a * e - b * c;
  if (Math.abs(det) < 1e-12) return { x: 0, y: 0 };
  return { x: (e * d.x - b * d.y) / det, y: (a * d.y - c * d.x) / det };
}

/**
 * Story 5.3: a right-click at `point` with Select: a markup not selected is selected (with its
 * group), empty space clears the selection (D6); the menu key keeps it. Opens the context menu.
 */
export function openMarkupMenu(point: Point, at: SelectContext, client: Point, keyboard: boolean, captionAt: CaptionAt): boolean {
  if (gesture) return false;
  commitMove();
  if (!keyboard) {
    const hit = hitAt(point, at, captionAt);
    if (!hit) setSelection([]);
    else if (!editorStore.getState().selection.ids.includes(hit.id)) setSelection(grouped(at, [hit.id]));
  }
  const vertex = keyboard ? null : deletableVertexAt(at, at.view.toDevice(point));
  setMarkupMenu({ documentId: at.documentId, pageIndex: at.pageIndex, view: at.view, point, client, ...(vertex ? { vertex } : {}) });
  notifyMarkups({ activeOnly: true });
  return true;
}

/** The fewest points a markup keeps when a vertex is deleted (a Cloud+: its cloud's); types not listed lose none. */
const MIN_POINTS_LEFT: Partial<Record<Markup["type"], number>> = { polygon: 3, area: 3, zone: 3, cloud: 3, cloudplus: 3, polyline: 2, polylength: 2 };

/** The points of `m` that a vertex deletion counts (a Cloud+'s cloud, not its text box). */
function deletablePoints(m: Markup): number {
  return m.type === "cloudplus" ? m.points.length - 4 : m.points.length;
}

/** The vertex of the one editable selected markup under device point `device` that can be deleted, else null. */
export function deletableVertexAt(at: SelectContext, device: Point): { markupId: string; index: number } | null {
  const editable = editableOnPage(at);
  if (editable.length !== 1) return null;
  const m = editable[0];
  const min = MIN_POINTS_LEFT[m.type];
  if (min === undefined || deletablePoints(m) <= min) return null;
  const handle = handleAt(handlesOf(editable, at.view), device, at.view.dpr);
  if (handle?.kind !== "vertex" || handle.index >= deletablePoints(m)) return null;
  return { markupId: m.id, index: handle.index };
}

/** Deletes vertex `index` of the markup (one undo step); refused when an area or zone would cross itself. */
export function deleteVertex(documentId: string, markupId: string, index: number): boolean {
  const m = markupsOf(editorStore.getState(), documentId).find((x) => x.id === markupId);
  if (!m || isLocked(m)) return false;
  const min = MIN_POINTS_LEFT[m.type];
  if (min === undefined || deletablePoints(m) <= min || index < 0 || index >= deletablePoints(m)) return false;
  const after = { ...m, points: m.points.filter((_, i) => i !== index) } as Markup;
  if ((after.type === "area" || after.type === "zone") && selfIntersects(after.points)) {
    toast({ title: after.type === "zone" ? CROSSING_ZONE_DELETE : CROSSING_AREA_DELETE, variant: "info" });
    return false;
  }
  executeOp({ kind: "markups.update", documentId, before: [m], after: [after] }, DELETE_VERTEX);
  return true;
}

/** Capture (2026-11-24): puts `markups` on the app's clipboard, as Ctrl+C would (Ctrl+V pastes them). */
export function setClipboardMarkups(markups: readonly Markup[]): void {
  clipboard = markups;
}

/** Story 5.3: whether the app's clipboard holds markups (the menus' Paste). */
export function hasClipboard(): boolean {
  return clipboard.length > 0;
}

/**
 * The delete toast's Undo (review R1): undoes the delete while it is still the last step of its
 * tab; after other edits (or in another tab) it puts back the markups still missing as a new step.
 */
function undoDelete(op: DocOp): () => void {
  const tabId = editorStore.getState().view.tabId;
  const command = editorStore.getState().history.histories[tabId ?? ""]?.past.at(-1);
  return () => {
    const state = editorStore.getState();
    if (command && state.view.tabId === tabId && state.history.histories[tabId ?? ""]?.past.at(-1) === command) return void undoActive();
    if (op.kind !== "markups.remove") return;
    const present = new Set(markupsOf(state, op.documentId).map((m) => m.id));
    if (op.markups.some((m) => present.has(m.id))) return;
    executeOp(invertOp(op), RESTORE_MARKUPS, tabId ?? undefined);
  };
}

/** Layer 3 with Select: the marquee or the lasso in progress (the accent, dashed, over a white halo). */
export function paintSelectGesture(c: CanvasRenderingContext2D, view: LayerView): void {
  const g = gesture;
  if (!g || !g.moved || (g.kind !== "marquee" && g.kind !== "lasso")) return;
  if (g.at.documentId !== view.documentId || g.at.pageIndex !== view.pageIndex) return;
  const pts = (g.kind === "marquee" ? [g.start, { x: g.points[0].x, y: g.start.y }, g.points[0], { x: g.start.x, y: g.points[0].y }] : g.points).map((p) =>
    view.toDevice(p),
  );
  if (pts.length < 2) return;
  c.save();
  c.beginPath();
  pts.forEach((p, i) => (i === 0 ? c.moveTo(p.x, p.y) : c.lineTo(p.x, p.y)));
  c.closePath();
  c.lineJoin = "miter";
  c.setLineDash([]);
  c.strokeStyle = view.colors.halo;
  c.lineWidth = 3 * view.dpr;
  c.stroke();
  c.setLineDash([4 * view.dpr, 3 * view.dpr]);
  c.strokeStyle = view.colors.selection;
  c.lineWidth = 1 * view.dpr;
  c.stroke();
  c.restore();
}

/** Forgets the gesture in progress (the tools are uninstalled, tests); `clipboard` too. */
export function resetSelectTool({ clipboard: clear = false } = {}): void {
  gesture = null;
  cached = null;
  lockedNoteAt = -Infinity;
  if (clear) clipboard = [];
}
