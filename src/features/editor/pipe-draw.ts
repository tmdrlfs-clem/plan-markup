/**
 * The Sprinkler panel's Pipe tool (founder 2026-12-22): it arms the Line tool in pipe mode. The first
 * click starts the pipe; as it stretches to the pointer heads come up along it at the head spacing
 * (the hazard class's maximum unless another is set first), each with its coverage circle and the
 * distances between them; the second click adds the pipe and its heads as one undo step. It stays
 * armed for the next pipe, until another tool is chosen or Esc.
 * Founder 2026-12-23: or it joins the heads already placed beside it, by flexis or straight branches,
 * as far off as the connect distance (`connect`, core/sprinkler/connections.ts).
 * Founder 2026-12-30: which of these it does is the way of designing chosen (sprinkler-way.ts).
 */
import { createStore } from "zustand/vanilla";

import { toast } from "@/components/ui/toast-store";
import { pageIdOf } from "@/core/calibration/calibration";
import { uuidv7 } from "@/core/ids/uuid";
import type { Point } from "@/core/markup/geometry";
import { PIPE_CONNECTS, type PipeConnect } from "@/core/schema/markup";
import { isHead, type HeadMarkup } from "@/core/sprinkler/heads";
import { isPipe, pipeWithHeads, type PipeMarkup } from "@/core/sprinkler/pipes";
import { ruleFor, type HazardClass } from "@/core/sprinkler/rules/rules";
import { zoneHazard } from "@/core/sprinkler/zone";
import { useMapStore } from "@/features/sprinkler/use-map-store";
import { setTool, viewerStore } from "@/features/viewer";

import { coverageStore } from "./coverage-overlay";
import { editorStore, isLocked, markupsOf, pageMarkups } from "./editor-store";
import { endGuideDraw, guideDrawStore } from "./guide-draw";
import { showHeadDimensions } from "./head-dimensions";
import { headHazardStore, zoneUnder } from "./head-place";
import { scaleOfPage } from "./page-scale";
import { headOfWay, sprinklerWayStore } from "./sprinkler-way";
import { executeOp } from "./undo-store";

export const ADD_PIPE = "Add pipe";
export const CALIBRATE_FOR_PIPES = "Calibrate this page to draw pipes";
export const PIPE_SETTINGS_KEY = "pm.pipe-settings.v1";
/** The limits of the two settings (mm). */
export const MIN_SPACING_MM = 100;
export const MAX_SPACING_MM = 100_000;
export const MIN_REACH_MM = 100;
export const MAX_REACH_MM = 10_000;
export const CHANGE_PIPE = "Change pipe";

export const pipeDrawStore = createStore<{ on: boolean }>(() => ({ on: false }));

export type PipeJoin = PipeConnect["kind"];
/**
 * `spacing`: head to head along a pipe (mm; null: the hazard class's maximum). `first`: the pipe's start
 * to its first head (mm). `join`: what a pipe joins the heads placed before it by (Auto connect);
 * `reach`: how far off a head it joins may be (mm).
 */
export type PipeSettings = { spacing: number | null; first: number; join: PipeJoin; reach: number };
const DEFAULTS: PipeSettings = { spacing: null, first: 0, join: "flexi", reach: 1500 };

const within = (v: unknown, min: number, max = MAX_SPACING_MM): v is number => typeof v === "number" && v >= min && v <= max;

/** The settings last used in this browser. */
export function rememberedPipeSettings(): PipeSettings {
  try {
    // `heads`: where the choice was kept until 2026-12-30.
    const raw = JSON.parse(window.localStorage.getItem(PIPE_SETTINGS_KEY) ?? "null") as (Partial<PipeSettings> & { heads?: string }) | null;
    return {
      spacing: within(raw?.spacing, MIN_SPACING_MM) ? raw.spacing : null,
      first: within(raw?.first, 0) ? raw.first : 0,
      join: PIPE_CONNECTS.find((k) => k === (raw?.join ?? raw?.heads)) ?? DEFAULTS.join,
      reach: within(raw?.reach, MIN_REACH_MM, MAX_REACH_MM) ? raw.reach : DEFAULTS.reach,
    };
  } catch {
    return DEFAULTS; // on the server, storage blocked, or not ours
  }
}

export const pipeSettingsStore = createStore<PipeSettings>(() => rememberedPipeSettings());

export function setPipeSettings(patch: Partial<PipeSettings>): void {
  pipeSettingsStore.setState(patch);
  try {
    window.localStorage.setItem(PIPE_SETTINGS_KEY, JSON.stringify(pipeSettingsStore.getState()));
  } catch {
    // Storage full or blocked: the settings are simply not remembered.
  }
}

/** The selected pipes that may change. */
export function selectedPipes(documentId: string): PipeMarkup[] {
  const state = editorStore.getState();
  const selected = new Set(state.selection.ids);
  return markupsOf(state, documentId)
    .filter(isPipe)
    .filter((p) => selected.has(p.id) && !isLocked(p, state));
}

/** Sets what pipes join heads by and how far off, for those drawn next, and changes the selected ones to it (one undo step); a pipe with heads along it only by another `join`. */
export function choosePipeJoin(patch: Partial<Pick<PipeSettings, "join" | "reach">>, documentId: string): void {
  setPipeSettings(patch);
  const settings = pipeSettingsStore.getState();
  const before: PipeMarkup[] = [];
  const after: PipeMarkup[] = [];
  for (const p of selectedPipes(documentId)) {
    const was = p.pipe.connect;
    const kind = patch.join ?? was?.kind;
    if (!kind) continue;
    const reach = patch.reach ?? was?.reach ?? settings.reach;
    if (kind === was?.kind && reach === was.reach) continue;
    before.push(p);
    after.push({ ...p, pipe: { ...p.pipe, connect: { ...was, kind, reach } } });
  }
  if (before.length > 0) executeOp({ kind: "markups.update", documentId, before, after }, CHANGE_PIPE);
}

/** The head spacing a pipe drawn for `hazard` gets (mm). */
export function headSpacing(hazard: HazardClass): number {
  return pipeSettingsStore.getState().spacing ?? ruleFor(coverageStore.getState().rules, hazard).Smax * 1000;
}

let unsubscribe: (() => void)[] = [];

/** Arms the Line tool to draw pipes; choosing any other tool, or the Line tool itself, ends it. */
export function armPipeDraw(): void {
  endGuideDraw();
  pipeDrawStore.setState({ on: true });
  setTool("line");
  showHeadDimensions();
  if (unsubscribe.length > 0) return;
  const { toolPicks } = viewerStore.getState();
  unsubscribe = [
    viewerStore.subscribe((s) => {
      if (s.tool !== "line" || s.toolPicks !== toolPicks) endPipeDraw();
    }),
    guideDrawStore.subscribe((s) => {
      if (s.on) endPipeDraw();
    }),
  ];
}

export function endPipeDraw(): void {
  if (pipeDrawStore.getState().on) pipeDrawStore.setState({ on: false });
  unsubscribe.forEach((u) => u());
  unsubscribe = [];
}

/** What a pipe drawn now does about the heads beside it; undefined: heads come up along it. */
export function pipeConnectOfWay(way = sprinklerWayStore.getState().way): PipeConnect | undefined {
  const { join, reach } = pipeSettingsStore.getState();
  if (way === "flexi") return { kind: "flexi", reach, each: true };
  return way === "auto" ? { kind: join, reach } : undefined;
}

/** Whether the Line tool's next line is a pipe. */
export function makesPipe(): boolean {
  return pipeDrawStore.getState().on && viewerStore.getState().tool === "line";
}

/** The pipe from `from` to `to` (page points) and its heads; null on an uncalibrated page. A pipe that starts in a zone takes its hazard class. */
export function pipeAt(from: Point, to: Point, documentId: string, pageIndex: number, newId?: () => string): [PipeMarkup, ...HeadMarkup[]] | null {
  const pageId = pageIdOf(documentId, pageIndex);
  const scale = scaleOfPage(pageId);
  if (!scale) return null;
  const zone = zoneUnder(from, documentId, pageIndex);
  const hazard = (zone ? zoneHazard(zone, useMapStore.getState().map) : null) ?? headHazardStore.getState().hazard;
  const connect = pipeConnectOfWay();
  const run = { spacing: headSpacing(hazard), first: pipeSettingsStore.getState().first, ...(connect ? { connect } : {}) };
  const there = pageMarkups(editorStore.getState(), documentId, pageId).filter(isHead);
  return pipeWithHeads(from, to, pageId, run, hazard, scale, new Date().toISOString(), there, newId ?? uuidv7, headOfWay());
}

/** Adds the pipe and its heads (one undo step); false (and a note) on an uncalibrated page. */
export function placePipe(from: Point, to: Point, documentId: string, pageIndex: number, tabId?: string): boolean {
  const markups = pipeAt(from, to, documentId, pageIndex);
  if (!markups) {
    notePipeScale();
    return false;
  }
  executeOp({ kind: "markups.add", documentId, markups }, ADD_PIPE, tabId);
  return true;
}

export function notePipeScale(): void {
  toast({ title: CALIBRATE_FOR_PIPES, variant: "info" });
}
