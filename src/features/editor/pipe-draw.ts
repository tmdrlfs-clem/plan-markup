/**
 * The Sprinkler panel's Pipe tool (founder 2026-12-22): it arms the Line tool in pipe mode. The first
 * click starts the pipe; as it stretches to the pointer heads come up along it at the head spacing
 * (the hazard class's maximum unless another is set first), each with its coverage circle and the
 * distances between them; the second click adds the pipe and its heads as one undo step. It stays
 * armed for the next pipe, until another tool is chosen or Esc.
 * Founder 2026-12-23: or it joins the heads already placed beside it, by flexis or straight branches,
 * as far off as the connect distance (`connect`, core/sprinkler/connections.ts).
 */
import { createStore } from "zustand/vanilla";

import { toast } from "@/components/ui/toast-store";
import { pageIdOf } from "@/core/calibration/calibration";
import { uuidv7 } from "@/core/ids/uuid";
import type { Point } from "@/core/markup/geometry";
import { PIPE_CONNECTS, type PipeConnect } from "@/core/schema/markup";
import { isHead, type HeadMarkup } from "@/core/sprinkler/heads";
import { isPipe, pipeWithHeads, type PipeMarkup } from "@/core/sprinkler/pipes";
import type { Hazard } from "@/core/sprinkler/rules/rules";
import { zoneHazard } from "@/core/sprinkler/zone";
import { useMapStore } from "@/features/sprinkler/use-map-store";
import { setTool, viewerStore } from "@/features/viewer";

import { coverageStore } from "./coverage-overlay";
import { editorStore, isLocked, markupsOf, pageMarkups } from "./editor-store";
import { endGuideDraw, guideDrawStore } from "./guide-draw";
import { showHeadDimensions } from "./head-dimensions";
import { headHazardStore, zoneUnder } from "./head-place";
import { scaleOfPage } from "./page-scale";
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

/** What a pipe does about heads: brings them up along it, or joins those beside it. */
export type PipeHeads = "along" | PipeConnect["kind"];
/**
 * `spacing`: head to head along a pipe (mm; null: the hazard class's maximum). `first`: the pipe's start
 * to its first head (mm). `heads`: what a pipe drawn now does; `reach`: how far off a head it joins may be (mm).
 */
export type PipeSettings = { spacing: number | null; first: number; heads: PipeHeads; reach: number };
const DEFAULTS: PipeSettings = { spacing: null, first: 0, heads: "along", reach: 1500 };

const within = (v: unknown, min: number, max = MAX_SPACING_MM): v is number => typeof v === "number" && v >= min && v <= max;

/** The settings last used in this browser. */
export function rememberedPipeSettings(): PipeSettings {
  try {
    const raw = JSON.parse(window.localStorage.getItem(PIPE_SETTINGS_KEY) ?? "null") as Partial<PipeSettings> | null;
    return {
      spacing: within(raw?.spacing, MIN_SPACING_MM) ? raw.spacing : null,
      first: within(raw?.first, 0) ? raw.first : 0,
      heads: PIPE_CONNECTS.find((k) => k === raw?.heads) ?? "along",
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

/** Sets what pipes do about heads (and how far off they join them) for those drawn next, and changes the selected ones to it (one undo step). */
export function choosePipeHeads(patch: Partial<Pick<PipeSettings, "heads" | "reach">>, documentId: string): void {
  setPipeSettings(patch);
  const settings = pipeSettingsStore.getState();
  const before: PipeMarkup[] = [];
  const after: PipeMarkup[] = [];
  for (const p of selectedPipes(documentId)) {
    const kind = patch.heads ?? p.pipe.connect?.kind ?? "along";
    const reach = patch.reach ?? p.pipe.connect?.reach ?? settings.reach;
    const connect = kind === "along" ? undefined : { kind, reach };
    if (connect?.kind === p.pipe.connect?.kind && connect?.reach === p.pipe.connect?.reach) continue;
    before.push(p);
    after.push({ ...p, pipe: { spacing: p.pipe.spacing, ...(connect ? { connect } : {}) } });
  }
  if (before.length > 0) executeOp({ kind: "markups.update", documentId, before, after }, CHANGE_PIPE);
}

/** The head spacing a pipe drawn for `hazard` gets (mm). */
export function headSpacing(hazard: Hazard): number {
  return pipeSettingsStore.getState().spacing ?? coverageStore.getState().rules.hazards[hazard].Smax * 1000;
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
  const { first, heads, reach } = pipeSettingsStore.getState();
  const run = { spacing: headSpacing(hazard), first, ...(heads === "along" ? {} : { connect: { kind: heads, reach } }) };
  const there = pageMarkups(editorStore.getState(), documentId, pageId).filter(isHead);
  return pipeWithHeads(from, to, pageId, run, hazard, scale, new Date().toISOString(), there, newId ?? uuidv7);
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
