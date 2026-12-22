// The 4541 panel's Dimensions toggle (founder request 2026-11-12): head-to-head and head-to-wall
// distances on the drawing, for setting heads out on site. Off by default. The dimensions are made
// on the fly from the zones and their heads (core/sprinkler/dimensions), cached per zone, painted
// over the markups and added to an export or print while the toggle is on.
// Founder 2026-12-22: pipes and heads outside the rooms have theirs too, red when one breaks the
// spacing rules; drawing a pipe switches them on, unless the designer switched them off.

import { createStore } from "zustand/vanilla";

import type { Calibration } from "@/core/calibration/calibration";
import type { DimensionMarkup, Markup, ZoneMarkup } from "@/core/schema/markup";
import { headDimensions, openDimensionMarkups, openDimensions } from "@/core/sprinkler/dimensions";
import { isHead, pageScaleOf, type HeadMarkup } from "@/core/sprinkler/heads";
import { isPipe, type PipeMarkup } from "@/core/sprinkler/pipes";
import type { HazardRule } from "@/core/sprinkler/rules/rules";
import { isZone, zoneHazard } from "@/core/sprinkler/zone";
import { useMapStore } from "@/features/sprinkler/use-map-store";
import { notifyMarkups } from "@/features/viewer";

import { coverageStore } from "./coverage-overlay";

/** `off`: the designer switched them off (a tool does not switch them on again). */
export const headDimensionsStore = createStore<{ on: boolean; off?: boolean }>(() => ({ on: false }));

export function setHeadDimensionsOn(on: boolean): void {
  headDimensionsStore.setState({ on, off: !on });
  notifyMarkups({});
}

/** Switches the dimensions on for a tool that lays heads out, unless the designer switched them off. */
export function showHeadDimensions(): void {
  const { on, off } = headDimensionsStore.getState();
  if (on || off) return;
  headDimensionsStore.setState({ on: true });
  notifyMarkups({});
}

export function resetHeadDimensions(): void {
  headDimensionsStore.setState({ on: false }, true);
  cache.clear();
  open = null;
}

type Scale = { calibration: Pick<Calibration, "xFactor" | "yFactor"> | null; userUnit: number };

/** The figures each head is held to: its zone's hazard class, else its own (null: none). `zones`: by id. */
export function headRules(zones: ReadonlyMap<string, ZoneMarkup>): (h: HeadMarkup) => HazardRule | null {
  const { rules } = coverageStore.getState();
  const map = useMapStore.getState().map;
  return (h) => {
    const zone = h.head.zoneId ? zones.get(h.head.zoneId) : undefined;
    const hazard = (zone ? zoneHazard(zone, map) : null) ?? h.head.hazard;
    return hazard ? rules.hazards[hazard] : null;
  };
}

/** The last result of openDimensionsOf (all pipes): they are asked for again on every repaint. */
let open: { inputs: readonly unknown[]; dims: DimensionMarkup[] } | null = null;

/**
 * The distances along and between pipes, and between heads outside the rooms, of the pages of
 * `markups`. `on`: only those of the pipe with this id (one being drawn).
 */
export function openDimensionsOf(markups: readonly Markup[], scaleOf: (pageId: string) => Scale | null, on?: string): DimensionMarkup[] {
  if (!headDimensionsStore.getState().on) return [];
  const { rules } = coverageStore.getState();
  const map = useMapStore.getState().map;
  const pages = new Map<string, { pipes: PipeMarkup[]; heads: HeadMarkup[] }>();
  const zones = new Map<string, ZoneMarkup>();
  for (const m of markups) {
    if (isZone(m)) zones.set(m.id, m);
    if (!isPipe(m) && !isHead(m)) continue;
    let page = pages.get(m.pageId);
    if (!page) pages.set(m.pageId, (page = { pipes: [], heads: [] }));
    if (isPipe(m)) page.pipes.push(m);
    else page.heads.push(m);
  }
  const ruleOf = headRules(zones);
  const scales = [...pages.keys()].map((id) => ({ id, scale: scaleOf(id) }));
  const inputs = [rules, map, ...scales.flatMap(({ id, scale }) => [id, scale?.calibration?.xFactor, scale?.calibration?.yFactor, scale?.userUnit]), ...markups];
  if (on === undefined && open && open.inputs.length === inputs.length && open.inputs.every((v, i) => v === inputs[i])) return open.dims;
  const dims: DimensionMarkup[] = [];
  const zoneIds = new Set(zones.keys());
  for (const { id, scale } of scales) {
    if (!scale?.calibration) continue;
    const s = pageScaleOf(scale.calibration, scale.userUnit);
    const { pipes, heads } = pages.get(id)!;
    const found = openDimensions(pipes, heads, ruleOf, s, zoneIds);
    // Zones number theirs from 100 000 up. The pipe being drawn is painted beside the stored ones: ids do not meet.
    dims.push(...openDimensionMarkups(on === undefined ? found : found.filter((d) => d.pipes.includes(on)), id, s, dims.length + 1));
  }
  if (on === undefined) open = { inputs, dims };
  return dims;
}

type Entry = { zone: ZoneMarkup; key: string; dims: DimensionMarkup[] };
const cache = new Map<string, Entry>();

/**
 * The head dimensions of the zones among `markups` (one page's, or a document's), then those of the
 * pipes and the heads outside them (openDimensionsOf), when the toggle is on. `scaleOf`: a page's calibration and UserUnit (null: not calibrated, no dimensions).
 */
export function headDimensionsOf(
  markups: readonly Markup[],
  scaleOf: (pageId: string) => Scale | null,
): DimensionMarkup[] {
  if (!headDimensionsStore.getState().on) return [];
  const byZone = new Map<string, HeadMarkup[]>();
  for (const m of markups) {
    if (!isHead(m) || !m.head.zoneId) continue;
    const list = byZone.get(m.head.zoneId);
    if (list) list.push(m);
    else byZone.set(m.head.zoneId, [m]);
  }
  const out: DimensionMarkup[] = [];
  let zi = 0;
  for (const z of markups) {
    if (!isZone(z)) continue;
    zi++;
    const heads = byZone.get(z.id);
    const scale = heads ? scaleOf(z.pageId) : null;
    if (!heads || !scale?.calibration) continue;
    const key = `${scale.calibration.xFactor}|${scale.calibration.yFactor}|${scale.userUnit}|${heads.map((h) => `${h.points[0].x},${h.points[0].y},${h.points[2].x},${h.points[2].y}`).join(";")}`;
    let e = cache.get(z.id);
    if (!e || e.zone !== z || e.key !== key) {
      // Ids are unique across the zones of a document (a zone has far fewer than 100 000 dimensions).
      e = { zone: z, key, dims: headDimensions(z, heads, scale.calibration, scale.userUnit, zi * 100_000) };
      cache.set(z.id, e);
    }
    out.push(...e.dims);
  }
  out.push(...openDimensionsOf(markups, scaleOf));
  return out;
}
