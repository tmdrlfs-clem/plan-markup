/**
 * Story 9.10 (FR76), reworked 2026-12-22 (founder: the designer lays heads out by hand): the
 * Sprinkler panel's Head tool. It arms the Stamp tool in head mode: each click adds a head there
 * (one undo step each), until another tool is chosen or Esc. No zone is needed: a head carries the
 * hazard class chosen in the panel, and one placed inside a zone takes that zone's.
 */
import { createStore } from "zustand/vanilla";

import { toast } from "@/components/ui/toast-store";
import { pageIdOf } from "@/core/calibration/calibration";
import { uuidv7 } from "@/core/ids/uuid";
import type { Point } from "@/core/markup/geometry";
import type { ZoneMarkup } from "@/core/schema/markup";
import { freeHeads, manualHead, toMm, zoneAt, type HeadMarkup } from "@/core/sprinkler/heads";
import { isPipe, ontoPipe } from "@/core/sprinkler/pipes";
import { HAZARDS, type Hazard } from "@/core/sprinkler/rules/rules";
import { isZone, zoneHazard } from "@/core/sprinkler/zone";
import { useMapStore } from "@/features/sprinkler/use-map-store";
import { setStampHeads, stampStore } from "@/features/tool-chest/stamp-store";
import { setTool, viewerStore } from "@/features/viewer";

import { editorStore, markupsOf, pageMarkups } from "./editor-store";
import { scaleOfPage } from "./page-scale";
import { executeOp } from "./undo-store";

export const ADD_HEAD = "Add head";
export const CHANGE_HEAD_HAZARD = "Change head hazard class";
export const CALIBRATE_FOR_HEADS = "Calibrate this page to add heads";

/** Whether the Head tool is armed (the panel's button); the flag lives with the Stamp tool's state. */
export const headPlaceStore = stampStore;

/** OH1 until one is chosen: it covers less than ELH, so a forgotten choice shows too little, not too much. */
const FIRST_HAZARD: Hazard = "OH1";
export const HEAD_HAZARD_KEY = "pm.head-hazard.v1";

/** The hazard class last chosen in this browser. */
export function rememberedHazard(): Hazard {
  try {
    const raw = window.localStorage.getItem(HEAD_HAZARD_KEY);
    return HAZARDS.find((h) => h === raw) ?? FIRST_HAZARD;
  } catch {
    return FIRST_HAZARD; // on the server, or storage blocked
  }
}

/** The hazard class new heads are placed for. */
export const headHazardStore = createStore<{ hazard: Hazard }>(() => ({ hazard: rememberedHazard() }));

/** Sets the hazard class of the heads to come, and of the selected heads that are in no zone (one undo step). */
export function chooseHeadHazard(hazard: Hazard, documentId: string): void {
  headHazardStore.setState({ hazard });
  try {
    window.localStorage.setItem(HEAD_HAZARD_KEY, hazard);
  } catch {
    // Storage full or blocked: the choice is simply not remembered.
  }
  const state = editorStore.getState();
  const selected = new Set(state.selection.ids);
  const before = freeHeads(markupsOf(state, documentId)).filter((h) => selected.has(h.id) && !h.locked && h.head.hazard !== hazard);
  if (before.length === 0) return;
  executeOp({ kind: "markups.update", documentId, before, after: before.map((h) => ({ ...h, head: { ...h.head, hazard } })) }, CHANGE_HEAD_HAZARD);
}

let unsubscribe: (() => void) | null = null;

/** Arms the Head tool; choosing any other tool (or arming a Tool Chest tool) ends it. */
export function armHeadPlace(): void {
  setStampHeads(true);
  setTool("stamp");
  unsubscribe ??= viewerStore.subscribe((s) => {
    if (s.tool !== "stamp") endHeadPlace();
  });
}

export function endHeadPlace(): void {
  setStampHeads(false);
  unsubscribe?.();
  unsubscribe = null;
}

/** Whether the Stamp tool adds heads now. */
export function placingHeads(): boolean {
  return stampStore.getState().heads && viewerStore.getState().tool === "stamp";
}

/** The zone under `point`, the topmost when they overlap; null: none. */
export function zoneUnder(point: Point, documentId: string, pageIndex: number): ZoneMarkup | null {
  return zoneAt(point, pageMarkups(editorStore.getState(), documentId, pageIdOf(documentId, pageIndex)).filter((m): m is ZoneMarkup => isZone(m)));
}

/** The head a click at `point` would add (on the pipe there, if any), or null on an uncalibrated page. */
export function headAt(point: Point, documentId: string, pageIndex: number, id = "00000000-0000-7000-8000-000000000000"): HeadMarkup | null {
  const pageId = pageIdOf(documentId, pageIndex);
  const scale = scaleOfPage(pageId);
  if (!scale) return null;
  const at = ontoPipe(point, pageMarkups(editorStore.getState(), documentId, pageId).filter(isPipe), scale);
  const zone = zoneUnder(at, documentId, pageIndex);
  const hazard = (zone ? zoneHazard(zone, useMapStore.getState().map) : null) ?? headHazardStore.getState().hazard;
  return manualHead(toMm(at, scale), pageId, zone?.id ?? null, hazard, scale, id, new Date().toISOString());
}

/** Adds a head at `point` (one undo step); false (and a note) on an uncalibrated page. */
export function placeHeadAt(point: Point, documentId: string, pageIndex: number): boolean {
  const head = headAt(point, documentId, pageIndex, uuidv7());
  if (!head) {
    toast({ title: CALIBRATE_FOR_HEADS, variant: "info" });
    return false;
  }
  executeOp({ kind: "markups.add", documentId, markups: [head] }, ADD_HEAD);
  return true;
}
