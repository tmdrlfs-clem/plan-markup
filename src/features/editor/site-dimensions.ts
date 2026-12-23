// Switching site dimensions on and off one by one (founder 2026-12-23: all of them at once are too
// many to read). The Sprinkler panel's Choose arms the Stamp tool to pick them: those switched off are
// drawn faint, and a click on one switches it on or off. Show, Hide and Only these do so for the
// selected heads and pipes, or for the whole page. What is switched off is kept with the heads and
// pipes (Markup.dimensionsOff) or the wall distance itself, so it is saved, printed and undone as such.
import { pageIdOf } from "@/core/calibration/calibration";
import type { Point } from "@/core/markup/geometry";
import type { DimensionMarkup, Markup } from "@/core/schema/markup";
import { connectionsOf } from "@/core/sprinkler/connections";
import { distanceToDimension } from "@/core/sprinkler/dimension-layout";
import { isHead } from "@/core/sprinkler/heads";
import { isPipe, pipeHeadIds } from "@/core/sprinkler/pipes";
import { isWallDimension } from "@/core/sprinkler/wall-dimensions";
import { setStampDimensions, stampStore } from "@/features/tool-chest/stamp-store";
import { setTool, viewerStore } from "@/features/viewer";

import { editorStore, pageMarkups } from "./editor-store";
import { allDimensions, captioned, headDimensionsStore, setHeadDimensionsOn, siteFigures, wallTouches } from "./head-dimensions";
import { calibrationOfPage, pageInfoOf, scaleOfPage } from "./page-scale";
import { executeOp } from "./undo-store";

export const SHOW_DIMENSIONS = "Show dimensions";
export const HIDE_DIMENSIONS = "Hide dimensions";

/** Whether the Stamp tool picks dimensions (the panel's Choose). */
export const dimensionPickStore = stampStore;

let unsubscribe: (() => void) | null = null;

/** Arms Choose; choosing any other tool ends it. The dimensions come on: there is nothing to pick else. */
export function armDimensionPick(): void {
  if (!headDimensionsStore.getState().on) setHeadDimensionsOn(true);
  setStampDimensions(true);
  setTool("stamp");
  unsubscribe ??= viewerStore.subscribe((s) => {
    if (s.tool !== "stamp") endDimensionPick();
  });
}

export function endDimensionPick(): void {
  setStampDimensions(false);
  unsubscribe?.();
  unsubscribe = null;
}

export function pickingDimensions(): boolean {
  return stampStore.getState().dimensions === true && viewerStore.getState().tool === "stamp";
}

/** One switch to throw: a worked-out dimension by its owner and key, or a stored wall distance. */
type Switch = { owner: string; key: string | null; touches: readonly string[]; off: boolean };

/** Throws `switches` to `off` in one undo step; how many changed. */
function throwSwitches(switches: readonly (Switch & { to: boolean })[], markups: readonly Markup[], documentId: string): number {
  const changes = switches.filter((s) => s.off !== s.to);
  if (changes.length === 0) return 0;
  const byOwner = new Map<string, (Switch & { to: boolean })[]>();
  for (const s of changes) byOwner.set(s.owner, [...(byOwner.get(s.owner) ?? []), s]);
  const before: Markup[] = [];
  const after: Markup[] = [];
  for (const m of markups) {
    const mine = byOwner.get(m.id);
    if (!mine) continue;
    before.push(m);
    if (isWallDimension(m)) {
      const { off: _off, ...rest } = m;
      void _off;
      after.push(mine[0].to ? { ...m, off: true } : rest);
      continue;
    }
    const keys = new Set(m.dimensionsOff);
    for (const s of mine) if (s.to) keys.add(s.key!);
      else keys.delete(s.key!);
    const { dimensionsOff: _keys, ...rest } = m;
    void _keys;
    after.push((keys.size > 0 ? { ...rest, dimensionsOff: [...keys] } : rest) as Markup);
  }
  executeOp({ kind: "markups.update", documentId, before, after }, changes.some((s) => s.to) && !changes.some((s) => !s.to) ? HIDE_DIMENSIONS : SHOW_DIMENSIONS);
  return changes.length;
}

/** Every dimension of the page as a switch. */
function switchesOf(markups: readonly Markup[]): Switch[] {
  const heads = markups.filter(isHead);
  return [
    ...allDimensions(markups).map((d) => ({ owner: d.touches[0], key: d.key, touches: d.touches, off: d.off })),
    ...markups.filter(isWallDimension).map((m) => ({ owner: m.id, key: null, touches: wallTouches(m, heads), off: m.off === true })),
  ];
}

/** The selected markups, with the heads on the pipes among them and those joined to these. */
function chosenIds(markups: readonly Markup[]): Set<string> {
  const { ids } = editorStore.getState().selection;
  const out = new Set([...ids, ...pipeHeadIds(ids, markups, scaleOfPage)]);
  const pipes = markups.filter(isPipe).filter((p) => out.has(p.id));
  const scale = pipes.length > 0 ? scaleOfPage(pipes[0].pageId) : null;
  if (scale) for (const c of connectionsOf(pipes, markups.filter(isHead), scale)) out.add(c.head.id);
  return out;
}

/**
 * Shows or hides the dimensions of the selected heads, pipes and wall distances, or with none of them
 * selected all of the page's; "only": shows the selected ones' and hides the rest. One undo step; how many changed.
 */
export function switchDimensions(what: "show" | "hide" | "only", documentId: string, pageIndex: number): number {
  if (what !== "hide" && !headDimensionsStore.getState().on) setHeadDimensionsOn(true);
  const markups = pageMarkups(editorStore.getState(), documentId, pageIdOf(documentId, pageIndex));
  const chosen = chosenIds(markups);
  const all = switchesOf(markups);
  const picked = all.filter((s) => s.touches.some((id) => chosen.has(id)));
  const some = markups.some((m) => chosen.has(m.id) && (isHead(m) || isPipe(m) || isWallDimension(m)));
  if (what === "only") {
    // One between a selected head and another is of both: it is shown only when both are selected.
    const heads = new Set(markups.filter(isHead).map((h) => h.id));
    const inside = new Set(picked.filter((s) => s.touches.every((id) => chosen.has(id) || !heads.has(id))));
    return some ? throwSwitches(all.map((s) => ({ ...s, to: !inside.has(s) })), markups, documentId) : 0;
  }
  return throwSwitches((some ? picked : all).map((s) => ({ ...s, to: what === "hide" })), markups, documentId);
}

/** The dimension of the page nearest `point` within `tolerance` (page units), shown or faint. */
export function dimensionAt(point: Point, documentId: string, pageIndex: number, tolerance: number): { markup: DimensionMarkup; off: boolean; owner: string; key: string | null } | null {
  const pageId = pageIdOf(documentId, pageIndex);
  const markups = pageMarkups(editorStore.getState(), documentId, pageId);
  const figures = siteFigures(markups, calibrationOfPage, true);
  const scale = calibrationOfPage(pageId);
  const upright = ((pageInfoOf(pageId)?.rotate ?? 0) * Math.PI) / 180;
  let best: { markup: DimensionMarkup; d: number } | null = null;
  const look = (m: DimensionMarkup) => {
    const d = distanceToDimension(captioned(m, scale), m.captionOffset, point, upright);
    if (d <= tolerance && (!best || d < best.d)) best = { markup: m, d };
  };
  [...figures.shown, ...figures.faint].forEach(look);
  for (const m of markups) {
    const drawn = isWallDimension(m) ? (figures.walls.get(m.id) ?? figures.faintWalls.get(m.id)) : undefined;
    if (drawn && isWallDimension(m)) look({ ...m, ...drawn });
  }
  const hit = best as { markup: DimensionMarkup; d: number } | null;
  if (!hit) return null;
  const { markup } = hit;
  if (markup.wall) return { markup, off: figures.faintWalls.has(markup.id), owner: markup.id, key: null };
  const one = figures.all.find((d) => d.markup.id === markup.id);
  return one ? { markup, off: one.off, owner: one.touches[0], key: one.key } : null;
}

/** Switches the dimension at `point` on or off (one undo step); false: none there. */
export function toggleDimensionAt(point: Point, documentId: string, pageIndex: number, tolerance: number): boolean {
  const hit = dimensionAt(point, documentId, pageIndex, tolerance);
  if (!hit) return false;
  const markups = pageMarkups(editorStore.getState(), documentId, pageIdOf(documentId, pageIndex));
  return throwSwitches([{ owner: hit.owner, key: hit.key, touches: [], off: hit.off, to: !hit.off }], markups, documentId) > 0;
}
