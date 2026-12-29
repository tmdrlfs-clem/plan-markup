/**
 * Story 9.2: the 4541 panel's Fill zone and Polygon zone, and Rectangle zone (founder 2026-12-30:
 * the distances to the walls come from the room's corners, so a room is two clicks). Each arms the
 * fill, area or rectangle tool in zone mode: what it finishes becomes a zone (no measurement),
 * until another tool is chosen.
 */
import { createStore } from "zustand/vanilla";

import type { Calibration } from "@/core/calibration/calibration";
import type { Point } from "@/core/markup/geometry";
import type { ZoneMarkup } from "@/core/schema/markup";
import { freeHeads, headCentre, type FreeHead } from "@/core/sprinkler/heads";
import { pointInRegion } from "@/core/sprinkler/placer/geometry";
import { isZone, newZone, withHazard } from "@/core/sprinkler/zone";
import { useMapStore } from "@/features/sprinkler/use-map-store";
import { setTool, viewerStore } from "@/features/viewer";

import { editorStore, markupsOf } from "./editor-store";
import { hazardForRoom } from "./head-place";

export const ADD_ZONE = "Add room";

export type ZoneDrawTool = "fill" | "area" | "rectangle";

export const zoneDrawStore = createStore<{ tool: ZoneDrawTool | null }>(() => ({
  tool: null,
}));

let unsubscribe: (() => void) | null = null;

/** Arms `tool` to make zones; choosing any other tool ends zone mode. */
export function armZoneDraw(tool: ZoneDrawTool): void {
  zoneDrawStore.setState({ tool });
  setTool(tool);
  unsubscribe ??= viewerStore.subscribe((s) => {
    const armed = zoneDrawStore.getState().tool;
    if (armed && s.tool !== armed) endZoneDraw();
  });
}

export function endZoneDraw(): void {
  if (zoneDrawStore.getState().tool !== null) zoneDrawStore.setState({ tool: null });
  unsubscribe?.();
  unsubscribe = null;
}

/** Whether `tool`'s next area is a zone. */
export function makesZone(tool: string): boolean {
  return zoneDrawStore.getState().tool === tool;
}

/** The document's zones. */
export function zonesOf(documentId: string): ZoneMarkup[] {
  return markupsOf(editorStore.getState(), documentId).filter(isZone);
}

/** The heads in no zone that a room with this outline takes in. */
export function headsWithin(documentId: string, ring: { pageId: string; outer: readonly Point[]; holes: readonly (readonly Point[])[] }): FreeHead[] {
  return freeHeads(markupsOf(editorStore.getState(), documentId)).filter((h) => h.pageId === ring.pageId && pointInRegion(headCentre(h), ring.outer, ring.holes));
}

/** The zone a finished ring makes on `documentId`. */
export function zoneOf(
  documentId: string,
  ring: {
    id: string;
    pageId: string;
    createdAt: string;
    outer: readonly Point[];
    holes: readonly (readonly Point[])[];
  },
  calibration: Calibration | null,
  userUnit: number,
): ZoneMarkup {
  // Story 9.3: the use is the mapping's default (the company's, else the platform's), unless the designer chose a class.
  const map = useMapStore.getState().map;
  const zone = newZone(ring, zonesOf(documentId), calibration, userUnit, map);
  const hazard = hazardForRoom(headsWithin(documentId, ring));
  return hazard ? withHazard(zone, hazard, map) : zone;
}
