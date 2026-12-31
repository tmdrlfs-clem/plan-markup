// The site dimensions (founder requests 2026-11-12, 12-22, 12-23): the distances between heads, along
// and between pipes, and to the walls, for setting heads out on site from the printed sheet. All but
// the stored wall distances (core/sprinkler/wall-dimensions) are made on the fly from the heads and
// pipes, painted over the markups and added to an export or print as they are shown. Red when one
// breaks the spacing rules. Their figures are sized to be read on A3 and kept clear of each other.
// The panel switches them all on or off, by kind, or one by one (site-dimensions.ts); drawing a pipe
// switches them on, unless the designer switched them off.

import { createStore } from "zustand/vanilla";

import { dimensionFigure } from "@/core/measure/length";
import type { Point } from "@/core/markup/geometry";
import type { DimensionMarkup, Markup, MarkupStyle, ZoneMarkup } from "@/core/schema/markup";
import { offsetOnPage, placeFigures, siteSize, type Captioned } from "@/core/sprinkler/dimension-layout";
import { BAD_DIMENSION_STYLE, HEAD_DIMENSION_STYLE, isOff, movedTo, openDimensionMarkups, openDimensions, zoneDimensions, type DimensionKind, type SiteDimension } from "@/core/sprinkler/dimensions";
import { isHead, pageScaleOf, toMm, type HeadMarkup } from "@/core/sprinkler/heads";
import { isPipe, type PipeMarkup } from "@/core/sprinkler/pipes";
import { ruleFor, type HazardRule } from "@/core/sprinkler/rules/rules";
import { headOfWall, isWallDimension, sameWallFigure, wallsChecked } from "@/core/sprinkler/wall-dimensions";
import { isZone, zoneHazard } from "@/core/sprinkler/zone";
import { useMapStore } from "@/features/sprinkler/use-map-store";
import { notifyMarkups } from "@/features/viewer";

import { coverageStore } from "./coverage-overlay";
import { calibrationOfPage, pageInfoOf, scaleOfPage, type PageCalibration } from "./page-scale";

export const DIMENSION_KINDS: readonly DimensionKind[] = ["heads", "walls", "pipes"];
/** `off`: the designer switched them off (a tool does not switch them on again). `kinds`: which are shown while they are on. */
export type SiteDimensionState = { on: boolean; off?: boolean; kinds: Readonly<Record<DimensionKind, boolean>> };
const FIRST: SiteDimensionState = { on: false, kinds: { heads: true, walls: true, pipes: true } };
export const SITE_DIMENSIONS_KEY = "pm.site-dimensions.v1";

/** What was shown last in this browser. */
export function rememberedDimensions(): SiteDimensionState {
  try {
    const raw = JSON.parse(window.localStorage.getItem(SITE_DIMENSIONS_KEY) ?? "null") as Partial<SiteDimensionState> | null;
    if (!raw) return FIRST;
    const kinds = Object.fromEntries(DIMENSION_KINDS.map((k) => [k, raw.kinds?.[k] !== false])) as Record<DimensionKind, boolean>;
    return { on: raw.on === true, off: raw.off === true, kinds };
  } catch {
    return FIRST; // on the server, storage blocked, or not ours
  }
}

export const headDimensionsStore = createStore<SiteDimensionState>(() => rememberedDimensions());

function set(patch: Partial<SiteDimensionState>): void {
  headDimensionsStore.setState(patch);
  try {
    window.localStorage.setItem(SITE_DIMENSIONS_KEY, JSON.stringify(headDimensionsStore.getState()));
  } catch {
    // Storage full or blocked: simply not remembered.
  }
  notifyMarkups({});
}

export function setHeadDimensionsOn(on: boolean): void {
  set({ on, off: !on });
}

/** Shows or hides one kind of dimension; one shown switches the dimensions on. */
export function setDimensionKind(kind: DimensionKind, shown: boolean): void {
  set({ kinds: { ...headDimensionsStore.getState().kinds, [kind]: shown }, ...(shown ? { on: true, off: false } : {}) });
}

/** Switches the dimensions on for a tool that lays heads out, unless the designer switched them off. */
export function showHeadDimensions(): void {
  const { on, off } = headDimensionsStore.getState();
  if (!on && !off) set({ on: true });
}

/** Shows the wall distances the designer has just asked for, though the dimensions were switched off (founder review 2026-12-24: they were added and nothing was seen). */
export function showWallDistances(): void {
  const { on, off, kinds } = headDimensionsStore.getState();
  if (!on || off || !kinds.walls) setDimensionKind("walls", true);
}

export function resetHeadDimensions(): void {
  headDimensionsStore.setState(FIRST, true);
  cache.clear();
  last = null;
}

/** Whether a stored wall distance is shown: until the designer switches the dimensions off, or its kind, or itself. */
export function wallShown(m: Markup): boolean {
  const { off, kinds } = headDimensionsStore.getState();
  return !isWallDimension(m) || (!off && kinds.walls && !m.off);
}

type Scale = Pick<PageCalibration, "calibration" | "userUnit">;
type ScaleOf = (pageId: string) => Scale | null;

/** The figures each head is held to: its zone's hazard class, else its own (null: none). `zones`: by id. */
export function headRules(zones: ReadonlyMap<string, ZoneMarkup>): (h: HeadMarkup) => HazardRule | null {
  const { rules } = coverageStore.getState();
  const map = useMapStore.getState().map;
  return (h) => {
    const zone = h.head.zoneId ? zones.get(h.head.zoneId) : undefined;
    const hazard = (zone ? zoneHazard(zone, map) : null) ?? h.head.hazard;
    return hazard ? ruleFor(rules, hazard) : null;
  };
}

type PageParts = { pipes: PipeMarkup[]; heads: HeadMarkup[] };

/** The heads and pipes of each page, and every zone by its id. */
function partsOf(markups: readonly Markup[]): { pages: Map<string, PageParts>; zones: Map<string, ZoneMarkup> } {
  const pages = new Map<string, PageParts>();
  const zones = new Map<string, ZoneMarkup>();
  for (const m of markups) {
    if (isZone(m)) zones.set(m.id, m);
    if (!isPipe(m) && !isHead(m)) continue;
    let page = pages.get(m.pageId);
    if (!page) pages.set(m.pageId, (page = { pipes: [], heads: [] }));
    if (isPipe(m)) page.pipes.push(m);
    else page.heads.push(m);
  }
  return { pages, zones };
}

/** The size of a page's site dimensions in its own units, with how far those along a pipe stand off it. */
function sizeOn(pageId: string, userUnit: number): { fontSize: number; width: number; offset: number } {
  const { fontSize, width } = siteSize(pageInfoOf(pageId));
  return { fontSize, width, offset: Math.max(9, fontSize * 1.3) / (userUnit > 0 ? userUnit : 1) };
}

type Entry = { zone: ZoneMarkup; rule: HazardRule | null; key: string; dims: ReturnType<typeof zoneDimensions> };
const cache = new Map<string, Entry>();

/** Every distance worked out from the heads and pipes of `markups`, shown or not, their figures in their usual places. */
export function allDimensions(markups: readonly Markup[], scaleOf: ScaleOf = calibrationOfPage): SiteDimension[] {
  const { pages, zones } = partsOf(markups);
  const owners = new Map(markups.map((m) => [m.id, m]));
  const out: SiteDimension[] = [];
  const byZone = new Map<string, HeadMarkup[]>();
  for (const { heads } of pages.values())
    for (const h of heads) {
      if (!h.head.zoneId) continue;
      const list = byZone.get(h.head.zoneId);
      if (list) list.push(h);
      else byZone.set(h.head.zoneId, [h]);
    }
  const { rules } = coverageStore.getState();
  const map = useMapStore.getState().map;
  let zi = 0;
  for (const z of zones.values()) {
    zi++;
    const heads = byZone.get(z.id);
    const scale = heads ? scaleOf(z.pageId) : null;
    if (!heads || !scale?.calibration) continue;
    const { fontSize, width } = sizeOn(z.pageId, scale.userUnit);
    const hazard = zoneHazard(z, map);
    const rule = hazard ? ruleFor(rules, hazard) : null;
    const key = `${scale.calibration.xFactor}|${scale.calibration.yFactor}|${scale.userUnit}|${fontSize}|${heads.map((h) => `${h.id},${h.points[0].x},${h.points[0].y},${h.points[2].x},${h.points[2].y}`).join(";")}`;
    let e = cache.get(z.id);
    if (!e || e.zone !== z || e.rule !== rule || e.key !== key) {
      // Ids are unique across the zones of a document (a zone has far fewer than 100 000 dimensions).
      e = { zone: z, rule, key, dims: zoneDimensions(z, heads, scale.calibration, scale.userUnit, zi * 100_000, { ...HEAD_DIMENSION_STYLE, fontSize, width }, rule) };
      cache.set(z.id, e);
    }
    for (const d of e.dims) out.push({ ...d, off: isOff(d, owners), moved: movedTo(d, owners) });
  }
  const ruleOf = headRules(zones);
  const zoneIds = new Set(zones.keys());
  let n = 1;
  for (const [id, { pipes, heads }] of pages) {
    const scale = scaleOf(id);
    if (!scale?.calibration) continue;
    const s = pageScaleOf(scale.calibration, scale.userUnit);
    const found = openDimensions(pipes, heads, ruleOf, s, zoneIds);
    // Zones number theirs from 100 000 up. The pipe being drawn is painted beside the stored ones: ids do not meet.
    openDimensionMarkups(found, id, s, n, sizeOn(id, scale.userUnit)).forEach((markup, i) => {
      const { id: d, pipes: on } = found[i];
      out.push({ ...d, touches: [...new Set([...d.touches, ...on])], markup, off: isOff(d, owners), moved: movedTo(d, owners) });
    });
    n += found.length;
  }
  return out;
}

/** How a stored wall distance is drawn: its style, and its figure moved clear of others. */
type WallLook = { style: MarkupStyle; captionOffset?: Point };
/** `shown`: the worked-out dimensions to draw. `faint`: those switched off one by one, while the designer chooses. `walls`: the stored ones shown, `faintWalls`: those switched off. */
export type SiteFigures = { all: readonly SiteDimension[]; shown: DimensionMarkup[]; faint: DimensionMarkup[]; walls: ReadonlyMap<string, WallLook>; faintWalls: ReadonlyMap<string, WallLook> };
let last: { inputs: readonly unknown[]; figures: SiteFigures } | null = null;
const FAINT = 0.3;
/** Wall distances stored before 2026-12-30 have a size worked out from their length, up to this (points). */
const FORMER_FONT_PT = 9;

/** The page's turn (radians): figures read upright as it is shown. */
export const uprightOf = (pageId: string): number => ((pageInfoOf(pageId)?.rotate ?? 0) * Math.PI) / 180;

/** The figure of a dimension as it is placed (page units). */
export function captioned(m: DimensionMarkup, scale: Scale): Captioned {
  const u = scale.userUnit > 0 ? scale.userUnit : 1;
  return { points: m.points, text: dimensionFigure(m, scale.calibration, u).text, fontSize: m.style.fontSize / u, width: m.style.width / u };
}

/** The stored wall distances shown among `markups` that are a head's, in mm. */
function wallEnds(markups: readonly Markup[], pages: ReadonlyMap<string, PageParts>): { pageId: string; a: Point; b: Point; head: string }[] {
  return markups.filter(isWallDimension).flatMap((m) => {
    const s = m.off ? null : scaleOfPage(m.pageId);
    const head = s ? headOfWall(m, pages.get(m.pageId)?.heads ?? [], s) : null;
    return s && head ? [{ pageId: m.pageId, a: toMm(m.points[0], s), b: toMm(m.points[1], s), head: head.id }] : [];
  });
}

/**
 * The site dimensions of `markups` (a page's, or a document's) as they are drawn now. `choosing`: those
 * switched off one by one are in it too, faint. Asked again on every repaint, so the last answer is kept.
 */
export function siteFigures(markups: readonly Markup[], scaleOf: ScaleOf = calibrationOfPage, choosing = false): SiteFigures {
  const state = headDimensionsStore.getState();
  const { rules } = coverageStore.getState();
  const pageIds = [...new Set(markups.map((m) => m.pageId))];
  const inputs = [state, choosing, rules, useMapStore.getState().map, ...pageIds.flatMap((id) => [scaleOf(id)?.calibration, scaleOf(id)?.userUnit, pageInfoOf(id)]), ...markups];
  if (last && last.inputs.length === inputs.length && last.inputs.every((v, i) => v === inputs[i])) return last.figures;

  const all = state.on ? allDimensions(markups, scaleOf) : [];
  const { pages, zones } = partsOf(markups);
  const ruleOf = headRules(zones);
  const seen: { m: DimensionMarkup; faint: boolean; wall: boolean; toWall: boolean; moved?: Point }[] = [];
  // A room's figure to a wall that a head's own wall distance gives already is not drawn beside it.
  const own = !state.off && state.kinds.walls ? wallEnds(markups, pages) : [];
  const given = (d: SiteDimension) => {
    const s = d.kind === "walls" ? scaleOfPage(d.markup.pageId) : null;
    if (!s) return false;
    const figure = { a: toMm(d.markup.points[0], s), b: toMm(d.markup.points[1], s), head: d.touches[0] };
    return own.some((w) => w.pageId === d.markup.pageId && sameWallFigure(w, figure));
  };
  for (const d of all) if (state.kinds[d.kind] && (choosing || !d.off) && !given(d)) seen.push({ m: d.markup, faint: d.off, wall: false, toWall: d.kind === "walls", moved: d.moved });
  if (!state.off && state.kinds.walls)
    for (const m of markups) {
      if (!isWallDimension(m) || (m.off && !choosing)) continue;
      // As large as the others, or larger when the designer made it so in Properties.
      const size = sizeOn(m.pageId, 1);
      const style = { ...m.style, fontSize: m.style.fontSize > FORMER_FONT_PT ? Math.max(size.fontSize, m.style.fontSize) : size.fontSize, width: Math.max(size.width, m.style.width) };
      seen.push({ m: { ...m, style }, faint: m.off === true, wall: true, toWall: true });
    }
  const shown: DimensionMarkup[] = [];
  const faint: DimensionMarkup[] = [];
  const walls = new Map<string, WallLook>();
  const faintWalls = new Map<string, WallLook>();
  const byPage = new Map<string, typeof seen>();
  for (const x of seen) {
    const list = byPage.get(x.m.pageId);
    if (list) list.push(x);
    else byPage.set(x.m.pageId, [x]);
  }
  for (const [pageId, list] of byPage) {
    const scale = scaleOf(pageId) ?? { calibration: null, userUnit: 1 };
    const parts = pages.get(pageId) ?? { pipes: [], heads: [] };
    const heads = parts.heads.map((h) => {
      const xs = h.points.map((p) => p.x);
      const ys = h.points.map((p) => p.y);
      return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
    });
    const lines = parts.pipes.map((p) => ({ a: p.points[0], b: p.points[1] }));
    const upright = uprightOf(pageId);
    const dims = list.map(({ m, toWall, wall, moved }): Captioned => {
      const d = captioned(m, scale);
      const fixed = wall ? m.captionOffset : moved && offsetOnPage(d, moved, upright);
      return { ...d, toWall, ...(fixed ? { fixed } : {}) };
    });
    const places = placeFigures(dims, heads, lines, upright);
    list.forEach((x, i) => {
      const moved = places[i].x !== 0 || places[i].y !== 0 ? { captionOffset: places[i] } : {};
      const pale = (style: MarkupStyle): MarkupStyle => (x.faint ? { ...style, opacity: FAINT } : style);
      if (x.wall) {
        const width = x.m.style.width;
        const [checked] = wallsChecked([x.m], parts.heads, ruleOf, scaleOfPage);
        const bad = checked !== x.m;
        (x.faint ? faintWalls : walls).set(x.m.id, { style: pale(bad ? { ...x.m.style, color: BAD_DIMENSION_STYLE.color, width: width * 2 } : x.m.style), ...moved });
      } else (x.faint ? faint : shown).push({ ...x.m, style: pale(x.m.style), ...moved });
    });
  }
  const figures = { all, shown, faint, walls, faintWalls };
  last = { inputs, figures };
  return figures;
}

/** The dimensions worked out from the heads and pipes of `markups` that are shown now, as dimension markups. `scaleOf`: a page's calibration and UserUnit (null: not calibrated, no dimensions). */
export function headDimensionsOf(markups: readonly Markup[], scaleOf: ScaleOf = calibrationOfPage): DimensionMarkup[] {
  return siteFigures(markups, scaleOf).shown;
}

/** The same for a PDF of `markups`: those of a head or pipe on one of the `hidden` layers go onto that layer, so they are not seen without it. */
export function headDimensionsForPdf(markups: readonly Markup[], hidden: ReadonlySet<string>): DimensionMarkup[] {
  const { shown, all } = siteFigures(markups);
  if (hidden.size === 0) return shown;
  const layerOf = new Map(markups.flatMap((m) => (m.layerId && hidden.has(m.layerId) ? [[m.id, m.layerId] as const] : [])));
  const touches = new Map(all.map((d) => [d.markup.id, d.touches]));
  return shown.map((m) => {
    const layerId = touches.get(m.id)?.map((id) => layerOf.get(id)).find((l) => l !== undefined);
    return layerId ? { ...m, layerId } : m;
  });
}

/** The distances along the pipe with this id (one being drawn) and to those beside it, when they are shown. */
export function openDimensionsOf(markups: readonly Markup[], scaleOf: ScaleOf, on: string): DimensionMarkup[] {
  const { on: shown, kinds } = headDimensionsStore.getState();
  if (!shown) return [];
  const { pages, zones } = partsOf(markups);
  const out: DimensionMarkup[] = [];
  for (const [id, { pipes, heads }] of pages) {
    const scale = scaleOf(id);
    if (!scale?.calibration || !pipes.some((p) => p.id === on)) continue;
    const s = pageScaleOf(scale.calibration, scale.userUnit);
    const found = openDimensions(pipes, heads, headRules(zones), s, new Set(zones.keys())).filter((d) => d.pipes.includes(on) && kinds[d.id.kind]);
    out.push(...openDimensionMarkups(found, id, s, 1, sizeOn(id, scale.userUnit)));
  }
  return out;
}

/** What a stored wall distance is measured at: its head (with itself). */
export function wallTouches(m: Markup, heads: readonly HeadMarkup[]): string[] {
  const s = isWallDimension(m) ? scaleOfPage(m.pageId) : null;
  const head = s && isWallDimension(m) ? headOfWall(m, heads, s) : null;
  return head ? [m.id, head.id] : [m.id];
}
