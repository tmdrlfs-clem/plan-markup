// The Sprinkler panel's To walls (founder 2026-12-23): the distances from heads to the walls round
// them, proposed from the drawing's own lines (core/sprinkler/walls) and added as one undo step. A
// proposal that ends on the wrong line is put right by dragging its end; the ones there are kept
// when it is asked again. They follow their heads, and one over the class's maximum is drawn red.
import { toast } from "@/components/ui/toast-store";
import { pageIdOf } from "@/core/calibration/calibration";
import type { Markup, ZoneMarkup } from "@/core/schema/markup";
import { headCentre, isHead, toMm } from "@/core/sprinkler/heads";
import { isPipe, pipeHeadIds } from "@/core/sprinkler/pipes";
import { WALL_REACH, isWallDimension, proposeWalls, wallDimension, wallsChecked, wallsFollowing, type WallDimension } from "@/core/sprinkler/wall-dimensions";
import { lineStops, wallLines } from "@/core/sprinkler/walls";
import { isZone } from "@/core/sprinkler/zone";
import { viewerCommands } from "@/features/viewer";

import { editorStore, isLocked, pageMarkups } from "./editor-store";
import { wallMask, wallsOf } from "./fill-tool";
import { headRules, showHeadDimensions } from "./head-dimensions";
import { scaleOfPage } from "./page-scale";
import { executeOp } from "./undo-store";

export const ADD_WALL_DISTANCES = "Add wall distances";
export const WALLS_NO_LINES = "The drawing's lines are still being read. Try again in a moment.";
export const WALLS_NO_HEADS = "Place or select heads first, then measure them to the walls.";
export const WALLS_NONE_FOUND = "No new walls found near these heads";
export const WALLS_NONE_HINT = "Show the app which lines are walls: with Dynamic fill, Alt+click a wall. Or draw the distance with the Dimension tool.";
/** How far a wall end can be dragged and still stop at lines (mm). */
const STOPS_MM = 20_000;

const zonesOf = (markups: readonly Markup[]) => new Map<string, ZoneMarkup>(markups.filter(isZone).map((z) => [z.id, z]));

/** Adds the distances to the walls of the selected heads (a pipe's: its heads), or with none selected of the page's heads in no room. How many were added. */
export function measureToWalls(documentId: string, pageIndex: number): number {
  const pageId = pageIdOf(documentId, pageIndex);
  const scale = scaleOfPage(pageId);
  if (!scale) return 0;
  const state = editorStore.getState();
  const markups = pageMarkups(state, documentId, pageId);
  const heads = markups.filter(isHead);
  const zones = zonesOf(markups);
  const chosen = new Set([...state.selection.ids, ...pipeHeadIds(state.selection.ids, markups, scaleOfPage)]);
  const selected = heads.filter((h) => chosen.has(h.id));
  // A room's heads have their wall distances from its outline.
  const targets = selected.length > 0 ? selected : heads.filter((h) => !h.head.zoneId || !zones.has(h.head.zoneId));
  if (targets.length === 0) {
    toast({ title: WALLS_NO_HEADS, variant: "info" });
    return 0;
  }
  const work = viewerCommands.linework(pageIndex);
  if (!work) {
    toast({ title: WALLS_NO_LINES, variant: "info" });
    return 0;
  }
  const ruleOf = headRules(zones);
  const reach = WALL_REACH * 1000 * Math.max(0, ...targets.map((h) => ruleOf(h)?.Smax ?? 0));
  const lines = wallLines(work, targets.map(headCentre), reach, scale, wallMask(work, wallsOf(documentId)));
  const ask = { targets, heads, pipes: markups.filter(isPipe), walls: markups.filter(isWallDimension), ruleOf, scale };
  let found = proposeWalls({ ...ask, lines });
  // A drawing whose walls are single lines: the nearest long line each way.
  if (found.length === 0 && !lines.any && ask.walls.length === 0) found = proposeWalls({ ...ask, lines: { ...lines, any: true } });
  if (found.length === 0) {
    toast({ title: WALLS_NONE_FOUND, description: WALLS_NONE_HINT, variant: "info" });
    return 0;
  }
  const createdAt = new Date().toISOString();
  const added = found.map(({ head, a, b }) => ({ ...wallDimension(a, b, pageId, scale, createdAt), ...(head.layerId ? { layerId: head.layerId } : {}) }));
  executeOp({ kind: "markups.add", documentId, markups: added }, ADD_WALL_DISTANCES);
  showHeadDimensions();
  return added.length;
}

/** Where the wall end of `m` stops when dragged: the drawing's lines across it (mm from its head). */
export function wallStopsOf(m: WallDimension, pageIndex: number): number[] {
  const scale = scaleOfPage(m.pageId);
  const work = scale ? viewerCommands.linework(pageIndex) : null;
  if (!scale || !work) return [];
  const a = toMm(m.points[0], scale);
  const b = toMm(m.points[1], scale);
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  return d > 0 ? lineStops(work, a, { x: (b.x - a.x) / d, y: (b.y - a.y) / d }, STOPS_MM, scale) : [];
}

/** How each wall distance of `markups` is drawn: in red when it is over its head's maximum. */
export function wallLook(markups: readonly Markup[]): (m: Markup) => Markup {
  if (!markups.some(isWallDimension)) return (m) => m;
  const heads = markups.filter(isHead);
  const ruleOf = headRules(zonesOf(markups));
  return (m) => (isWallDimension(m) ? wallsChecked([m], heads, ruleOf, scaleOfPage)[0] : m);
}

/**
 * The wall distances of `stored` as a gesture has them now (`now`: gestureMarkups of it): those of a
 * head being moved go with it, those of a head cut off or past the wall are not there.
 */
export function wallsDuring(stored: readonly Markup[], now: readonly Markup[]): readonly Markup[] {
  if (!stored.some(isWallDimension)) return stored;
  const follow = now === stored ? null : wallsFollowing(stored, now, stored.filter((m) => !isLocked(m)), scaleOfPage);
  if (!follow || follow.size === 0) return stored;
  return stored.flatMap((m) => {
    const w = follow.get(m.id);
    return w === null ? [] : [w ?? m];
  });
}

