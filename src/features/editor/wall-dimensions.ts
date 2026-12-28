// The Sprinkler panel's To walls (founder 2026-12-23): the distances from heads to the walls round
// them, proposed from the drawing's own lines (core/sprinkler/walls) and added as one undo step. A
// proposal that ends on the wrong line is put right by dragging its end; the ones there are kept
// when it is asked again. They follow their heads, and one over the class's maximum is drawn red.
import { toast } from "@/components/ui/toast-store";
import { pageIdOf } from "@/core/calibration/calibration";
import type { SimpleDocOp } from "@/core/commands/ops";
import type { Point } from "@/core/markup/geometry";
import type { Markup, ZoneMarkup } from "@/core/schema/markup";
import { isOff, openDimensions, type OpenDimension } from "@/core/sprinkler/dimensions";
import { headCentre, isHead, toMm } from "@/core/sprinkler/heads";
import { isPipe, pipeHeadIds } from "@/core/sprinkler/pipes";
import { FAR_REACH, isWallDimension, proposeWalls, wallDimension, wallsFollowing, type WallDimension } from "@/core/sprinkler/wall-dimensions";
import { lineStops, wallBetween, wallLines } from "@/core/sprinkler/walls";
import { isZone } from "@/core/sprinkler/zone";
import { viewerCommands } from "@/features/viewer";

import { editorStore, isLocked, pageMarkups } from "./editor-store";
import { wallMask, wallsOf } from "./fill-tool";
import { headRules, showWallDistances, siteFigures } from "./head-dimensions";
import { scaleOfPage } from "./page-scale";
import { executeOp } from "./undo-store";

export const ADD_WALL_DISTANCES = "Add wall distances";
export const WALLS_NO_LINES = "The drawing's lines are still being read. Try again in a moment.";
export const WALLS_NO_HEADS = "Place or select heads first, then measure them to the walls.";
export const WALLS_NONE_FOUND = "No new walls found near these heads";
export const WALLS_NONE_HINT = "Show the app which lines are walls: with Dynamic fill, Alt+click a wall. Or draw the distance with the Dimension tool.";
export const WALLS_HIDDEN_HINT = "They ran through a wall into the next room. Choose, or Show all, brings them back.";
export const wallsHidden = (n: number) => `${n} ${n === 1 ? "distance" : "distances"} through walls switched off`;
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
  const reach = FAR_REACH * 1000 * Math.max(0, ...targets.map((h) => ruleOf(h)?.Smax ?? 0));
  const lines = wallLines(work, targets.map(headCentre), reach, scale, wallMask(work, wallsOf(documentId)));
  const pipes = markups.filter(isPipe);
  // Founder 2026-12-23: the figures the drawing shows already; each head they do not set out gets a wall.
  const links = openDimensions(pipes, heads, ruleOf, scale, new Set(zones.keys()));
  const between = (a: Point, b: Point) => wallBetween(lines, a, b);
  const ask = { targets, heads, pipes, walls: markups.filter(isWallDimension), ruleOf, scale, links, between };
  let found = proposeWalls({ ...ask, lines });
  // A drawing whose walls are single lines: the nearest long line each way.
  if (found.length === 0 && !lines.any && ask.walls.length === 0) found = proposeWalls({ ...ask, lines: { ...lines, any: true }, between: undefined });
  // Asked for, so they are seen, those there already too.
  if (found.length > 0 || ask.walls.length > 0) showWallDistances();
  if (found.length === 0) {
    toast({ title: WALLS_NONE_FOUND, description: WALLS_NONE_HINT, variant: "info" });
    return 0;
  }
  const createdAt = new Date().toISOString();
  const added = found.map(({ head, a, b }) => ({ ...wallDimension(a, b, pageId, scale, createdAt), ...(head.layerId ? { layerId: head.layerId } : {}) }));
  const add: SimpleDocOp = { kind: "markups.add", documentId, markups: added };
  const hide = throughWalls(links, new Set(found.map((f) => f.head.id)), markups, between);
  executeOp(hide.after.length > 0 ? { kind: "compound", documentId, ops: [add, { kind: "markups.update", documentId, before: hide.before, after: hide.after }] } : add, ADD_WALL_DISTANCES);
  if (hide.count > 0) toast({ title: wallsHidden(hide.count), description: WALLS_HIDDEN_HINT, variant: "info" });
  return added.length;
}

/**
 * The heads `measured` just now with their distances to a head in the next room switched off (founder
 * review 2026-12-24): no tape goes through the wall, and each has its own walls to go by. Along a pipe
 * they stay: the pipe is cut and hung by them.
 */
function throughWalls(links: readonly OpenDimension[], measured: ReadonlySet<string>, markups: readonly Markup[], between: (a: Point, b: Point) => boolean): { before: Markup[]; after: Markup[]; count: number } {
  const owners = new Map(markups.map((m) => [m.id, m]));
  const keys = new Map<string, string[]>();
  let count = 0;
  for (const { a, b, id, pipes } of links) {
    if (id.kind !== "heads" || pipes.length > 0 || isOff(id, owners) || !id.touches.some((t) => measured.has(t)) || !between(a, b)) continue;
    keys.set(id.touches[0], [...(keys.get(id.touches[0]) ?? []), id.key]);
    count++;
  }
  const before = markups.filter((m) => keys.has(m.id));
  return { before, after: before.map((m) => ({ ...m, dimensionsOff: [...(m.dimensionsOff ?? []), ...keys.get(m.id)!] }) as Markup), count };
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

/** How each wall distance of `markups` is drawn now: readable on A3, clear of the others, in red when it is over its head's maximum; null: switched off (`choosing`: faint). */
export function wallLook(markups: readonly Markup[], choosing = false): (m: Markup) => Markup | null {
  if (!markups.some(isWallDimension)) return (m) => m;
  const { walls, faintWalls } = siteFigures(markups, undefined, choosing);
  const known = new Set(markups.map((m) => m.id));
  return (m) => {
    if (!isWallDimension(m) || !known.has(m.id)) return m;
    const look = walls.get(m.id) ?? faintWalls.get(m.id);
    return look ? { ...m, ...look } : null;
  };
}

/** `now` with its wall distances as `following` (wallsDuring of `kept`) has them: those that go with a head being moved. */
export function withWallsOf(now: readonly Markup[], following: readonly Markup[], kept: readonly Markup[]): readonly Markup[] {
  if (following === kept) return now;
  const stored = new Set(kept);
  const walls = new Map(following.filter(isWallDimension).map((w) => [w.id, w]));
  return now.flatMap((m) => {
    if (!isWallDimension(m)) return [m];
    const w = walls.get(m.id);
    return !w ? [] : [stored.has(w) ? m : w];
  });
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

