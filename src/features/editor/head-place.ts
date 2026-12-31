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
import { markupBounds, type Point } from "@/core/markup/geometry";
import type { ZoneMarkup } from "@/core/schema/markup";
import { freeHeads, isHead, manualHead, toMm, zoneAt, type HeadMarkup } from "@/core/sprinkler/heads";
import { connectionsOf } from "@/core/sprinkler/connections";
import { isPipe, ontoPipe } from "@/core/sprinkler/pipes";
import { CUSTOM_START, customHazard, hazardClassOf, isCustom, type CustomHazard, type HazardClass } from "@/core/sprinkler/rules/hazard";
import { isZone, withHazard, zoneHazard } from "@/core/sprinkler/zone";
import { useMapStore } from "@/features/sprinkler/use-map-store";
import { setStampHeads, stampStore } from "@/features/tool-chest/stamp-store";
import { setTool, viewerStore } from "@/features/viewer";

import { editorStore, isLocked, isShown, markupsOf, pageMarkups, setSelection } from "./editor-store";
import { scaleOfPage } from "./page-scale";
import { headOfWay, sprinklerWayStore } from "./sprinkler-way";
import { executeOp } from "./undo-store";

export const ADD_HEAD = "Add head";
export const CHANGE_HEAD_HAZARD = "Change head hazard class";
export const CHANGE_ROOM_HAZARD = "Change room hazard class";
/** Founder 2026-12-30: a head that was there already, joined to its pipe by hand. */
export const JOIN_HEAD = "Join head to pipe";
export const CALIBRATE_FOR_HEADS = "Calibrate this page to add heads";

/** Whether the Head tool is armed (the panel's button); the flag lives with the Stamp tool's state. */
export const headPlaceStore = stampStore;

/** ELH until one is chosen (founder 2026-12-30; OH1 before). It allows the widest spacing: for a higher class, that class has to be chosen first. */
const FIRST_HAZARD: HazardClass = "ELH";
export const HEAD_HAZARD_KEY = "pm.head-hazard.v1";
/** The Custom class set last, for the next time Custom is chosen. */
export const CUSTOM_HAZARD_KEY = "pm.custom-hazard.v1";

/** The hazard class kept in this browser under `key` (a former OH1 to OH3 is OH); null: none yet. */
function storedHazard(key = HEAD_HAZARD_KEY): HazardClass | null {
  try {
    return hazardClassOf(window.localStorage.getItem(key));
  } catch {
    return null; // on the server, or storage blocked
  }
}

/** The hazard class last chosen in this browser. */
export const rememberedHazard = (): HazardClass => storedHazard() ?? FIRST_HAZARD;

/** What choosing Custom gives: the figures set last in this browser, else EHH's 3 m × 3 m. */
export function rememberedCustom(): CustomHazard {
  const last = storedHazard(CUSTOM_HAZARD_KEY);
  return last && isCustom(last) ? last : customHazard(CUSTOM_START)!;
}

/** The hazard class new heads are placed for, and whether the designer chose it (else it is the first one). */
export const headHazardStore = createStore<{ hazard: HazardClass; chosen: boolean }>(() => ({ hazard: rememberedHazard(), chosen: storedHazard() !== null }));

/** Sets the hazard class of the heads to come (the panel arms Head and Pipe with the class it shows). */
export function setNewHeadHazard(hazard: HazardClass): void {
  const now = headHazardStore.getState();
  if (now.hazard !== hazard || !now.chosen) headHazardStore.setState({ hazard, chosen: true });
  try {
    window.localStorage.setItem(HEAD_HAZARD_KEY, hazard);
    if (isCustom(hazard)) window.localStorage.setItem(CUSTOM_HAZARD_KEY, hazard);
  } catch {
    // Storage full or blocked: the choice is simply not remembered.
  }
}

/** Sets the hazard class of the heads to come, and of the selected rooms and heads that are in no room (one undo step). */
export function chooseHeadHazard(hazard: HazardClass, documentId: string): void {
  setNewHeadHazard(hazard);
  const state = editorStore.getState();
  const selected = new Set(state.selection.ids);
  const markups = markupsOf(state, documentId);
  const map = useMapStore.getState().map;
  const heads = freeHeads(markups).filter((h) => selected.has(h.id) && !h.locked && h.head.hazard !== hazard);
  const rooms = markups.filter((m): m is ZoneMarkup => isZone(m) && selected.has(m.id) && !m.locked && zoneHazard(m, map) !== hazard);
  if (heads.length + rooms.length === 0) return;
  const after = [...heads.map((h) => ({ ...h, head: { ...h.head, hazard } })), ...rooms.map((z) => withHazard(z, hazard, map))];
  executeOp({ kind: "markups.update", documentId, before: [...heads, ...rooms], after }, heads.length > 0 ? CHANGE_HEAD_HAZARD : CHANGE_ROOM_HAZARD);
}

/**
 * The class a room drawn now takes (founder 2026-12-30: a room's use cannot be told from the drawing,
 * so the designer's choice counts): that of the heads it takes in, when they agree, else the one
 * chosen in the panel; null: none chosen yet, so the mapping's default use gives it.
 */
export function hazardForRoom(heads: readonly { head: { hazard: HazardClass } }[]): HazardClass | null {
  const classes = new Set(heads.map((h) => h.head.hazard));
  if (classes.size === 1) return [...classes][0];
  const { hazard, chosen } = headHazardStore.getState();
  return chosen ? hazard : null;
}

let unsubscribe: (() => void) | null = null;
/** The heads added since the Head tool was armed, the last one last (Delete takes them back). */
let placed: string[] = [];

/** Arms the Head tool; choosing any other tool (or arming a Tool Chest tool) ends it. */
export function armHeadPlace(): void {
  placed = [];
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
  return manualHead(toMm(at, scale), pageId, zone?.id ?? null, hazard, scale, id, new Date().toISOString(), headOfWay());
}

/** The topmost head whose symbol is within `tolerance` (page points) of `point`; null: none. */
export function headOn(point: Point, documentId: string, pageIndex: number, tolerance = 0): HeadMarkup | null {
  const state = editorStore.getState();
  return (
    pageMarkups(state, documentId, pageIdOf(documentId, pageIndex)).findLast((m): m is HeadMarkup => {
      if (!isHead(m) || !isShown(m, state)) return false;
      const b = markupBounds(m);
      return point.x >= b.x - tolerance && point.x <= b.x + b.width + tolerance && point.y >= b.y - tolerance && point.y <= b.y + b.height + tolerance;
    }) ?? null
  );
}

/**
 * Founder 2026-12-30 (Delete did nothing while the Head tool was on): the head Delete removes then,
 * the one under the pointer, else the last one added since the tool was armed; null: none.
 */
export function headToDelete(pointer: Point | null, documentId: string, pageIndex: number, tolerance = 0): string | null {
  const under = pointer ? headOn(pointer, documentId, pageIndex, tolerance) : null;
  if (under) return under.id;
  const there = new Set(pageMarkups(editorStore.getState(), documentId, pageIdOf(documentId, pageIndex)).map((m) => m.id));
  return placed.findLast((id) => there.has(id)) ?? null;
}

/** Whether a pipe of its page takes `head`, as it is given here. */
export function joinsPipe(head: HeadMarkup, documentId: string): boolean {
  const scale = scaleOfPage(head.pageId);
  const pipes = scale ? pageMarkups(editorStore.getState(), documentId, head.pageId).filter(isPipe) : [];
  return scale !== null && connectionsOf(pipes, [head], scale).length > 0;
}

/**
 * Heads one by one onto their pipe (sprinkler-way.ts): the head under a click, joined, when a pipe
 * beside it would take it and has not yet; null: another way, or nothing to join.
 */
export function joinedByHand(there: HeadMarkup, documentId: string): HeadMarkup | null {
  if (sprinklerWayStore.getState().way !== "flexi" || there.head.flexi || isLocked(there, editorStore.getState()) || joinsPipe(there, documentId)) return null;
  const joined = { ...there, head: { ...there.head, flexi: true as const } };
  return joinsPipe(joined, documentId) ? joined : null;
}

/**
 * Adds a head at `point` (one undo step); false (and a note) on an uncalibrated page. On a head that
 * is there already nothing is added (two would lie on top of each other): that head is joined to the
 * pipe beside it when it is to be joined by hand, else it is selected.
 */
export function placeHeadAt(point: Point, documentId: string, pageIndex: number): boolean {
  const there = headOn(point, documentId, pageIndex);
  if (there) {
    const joined = joinedByHand(there, documentId);
    if (joined) executeOp({ kind: "markups.update", documentId, before: [there], after: [joined] }, JOIN_HEAD);
    else setSelection([there.id]);
    return true;
  }
  const head = headAt(point, documentId, pageIndex, uuidv7());
  if (!head) {
    toast({ title: CALIBRATE_FOR_HEADS, variant: "info" });
    return false;
  }
  executeOp({ kind: "markups.add", documentId, markups: [head] }, ADD_HEAD);
  placed.push(head.id);
  setSelection([]);
  return true;
}
