"use client";
// Story 9.2 (FR70, UX-DR24): the 4541 panel. An uncalibrated page asks for a
// calibration first; a calibrated one shows the checklist, Polygon zone
// (founder 2026-12-02: Fill zone is hidden, clicked corners are surer on real
// drawings), and the page's zones (name, use, hazard chip, area). A row
// and the canvas share the selection; a selected zone's holes are tagged here.
// Story 9.3 (FR71): each row's use dropdown sets the hazard class through the
// use -> hazard mapping (the company's, else the platform's); the selected
// zone shows its rule figures and ruleset version to check against the standard.
// Story 9.8 (FR73): Place heads fills the selected zones (or all of the page's)
// zone by zone, with progress, Cancel and an error card per infeasible zone.
// Story 9.9 (FR75): the coverage overlay toggle and its shape (circle or square).
// Founder 2026-12-22: the panel is the Sprinkler tools. The designer lays heads
// out by hand (Head, for the chosen hazard class, no zone needed); zones are an
// optional room check; auto placement is set aside (auto-place.ts). Pipe draws a pipe
// with heads along it at the head spacing (the class's maximum unless set), or
// (2026-12-23) joins the heads already placed beside it by flexis or branches.
// The site dimensions are switched on and off here, all, by kind or one by one.
// Founder 2026-12-30: the panel starts from the four ways to design (ways.tsx); the one chosen shows
// its own tools, the measure switch and its settings, then the rooms and their checks.
// Story 9.10 (FR76): Add head; a re-run on zones that hold heads confirms its
// scope first; each zone row shows the live check of its heads.
import { Ban, Check, CircleDot, CirclePlus, Eye, EyeOff, Info, LandPlot, Minus, MousePointerClick, MoveHorizontal, Pentagon, Ruler, Square, TriangleAlert, Waypoints, X } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "zustand";

import { AlertDialog } from "@/components/ui/alert-dialog";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { NumberField } from "@/components/ui/number-field";
import { Select } from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import { cx } from "@/components/ui/cx";
import { pageIdOf, type Calibration } from "@/core/calibration/calibration";
import { markupBounds } from "@/core/markup/geometry";
import { HOLE_TAGS, type HoleTag, type ZoneMarkup } from "@/core/schema/markup";
import type { OracleReport } from "@/core/sprinkler/oracle";
import { ADVISORY_NOTICE, reportRows, ruleBreaks, zoneStatus, type ZoneStatus } from "@/core/sprinkler/report";
import { CUSTOM, hazardName, isCustom } from "@/core/sprinkler/rules/hazard";
import { HAZARDS, rowSpacingLimit, ruleFor, rulesetLabel, type Hazard, type HazardClass, type HazardRule, type RuleSet, type RuleSetRef, type UseHazardMap } from "@/core/sprinkler/rules/rules";
import { MAPPING_SOURCE_LABELS, figureRows, figuresOf, useOptions, type MappingSource } from "@/core/sprinkler/use-map";
import { HOLE_TAG_LABELS, ZONE_COLOR, formatZoneArea, holeTagOf, isZone, mappingChange, withHoleTag, withUse, zoneAreaM2, zoneChecklist, zoneHazard } from "@/core/sprinkler/zone";
import { openCalibrate } from "@/features/calibration";
import { MAX_REACH_MM, MAX_SPACING_MM, MIN_REACH_MM, MIN_SPACING_MM, armPipeDraw, choosePipeJoin, measureToWalls, pipeDrawStore, pipeSettingsStore, setPipeSettings, chooseHeadHazard, setNewHeadHazard, headHazardStore, rememberedCustom, revealFlag, armGuideDraw, guideDrawStore, DIMENSION_KINDS, armDimensionPick, dimensionPickStore, headDimensionsStore, setDimensionKind, setHeadDimensionsOn, showHeadDimensions, switchDimensions, armHeadPlace, coverageStore, editorStore, executeOp, headPlaceStore, markupsOf, armZoneDraw, setCoverageOn, setCoverageShape, setSelection, zoneDrawStore, setSprinklerWay, listSprinklerWays, sprinklerWayStore, type PipeJoin, type SprinklerWay } from "@/features/editor";
import { FirstUseTip } from "@/features/tips";
import { hasDocument, setTool, viewerCommands, viewerStore } from "@/features/viewer";

import { circleRadiusMm } from "@/core/sprinkler/coverage";
import { freeHeads, headsOfZone, isHead, placedWith } from "@/core/sprinkler/heads";
import { isPipe } from "@/core/sprinkler/pipes";
import type { DimensionKind } from "@/core/sprinkler/dimensions";
import { isWallDimension } from "@/core/sprinkler/wall-dimensions";

import { getRuleSetInUse, getUseHazardMap } from "./actions";
import { autoPlaceShown } from "./auto-place";
import type { FlagRef } from "./check-store";
import { CUSTOM_NOTE, CustomFigures } from "./custom-figures";
import { startLiveCheck, zoneCheckStore } from "./live-check";
import { cancelPlaceHeads, placeHeads, placeRunStore, placeScope, setRunSinks, type PlaceScope, type ZoneErrorCard } from "./place-run";
import { loadRules, rulesStore } from "./rules-store";
import { serverRunSinks } from "./run-sinks";
import { loadUseMap, useMapStore } from "./use-map-store";
import { WayHeader, WayList } from "./ways";

export const CALIBRATE_FIRST = "Calibrate this page first";
export const CALIBRATE_FIRST_HINT = "Head coverage and spacing are in real units, so the sprinkler tools need this page's scale.";
export const ZONES_TIP = "Click a room's corners to outline it; click the first corner again, or hold the last click, to close it. Each room takes a use; the use sets its hazard class.";
export const NO_ZONES = "No rooms outlined on this page.";
export const ROOM_CHECK_HINT = "Outline one on the inside faces of its walls: its heads are measured to them and checked for spacing, walls, area per head and gaps.";
export const RECTANGLE_ZONE_HINT = "Click one corner of the room, then the opposite one, on the inside faces of its walls. Esc to stop.";
export const POLYGON_ZONE_HINT = "For a room that is not a rectangle: click its corners, and close on the first one or hold the last click. Esc to stop.";
export const CHANGE_HOLE_TAG = "Change hole tag";
export const CHANGE_USE = "Change use";
export const UNMAPPED_USE = "This use is not in the mapping. Choose a use to set the hazard class.";
export const DRAFT_MAPPING = "draft, not yet verified";
export const COVERAGE_HINT = "Show each head's circle, half the maximum spacing: circles that touch are at the maximum spacing. In an outlined room, areas no head covers are hatched.";
export const PLACE_HEADS_HINT = "Lays heads out by the rules in the selected rooms, or in every room on this page when none is selected.";
/** Story 9.11: status changes are announced once they have held this long (ms). */
export const ANNOUNCE_DELAY_MS = 600;
export const DIMENSIONS_HINT = "Show the distances between heads and pipes (red: outside the spacing rules) and to the walls, sized to read on an A3 print. What is shown is exported and printed.";
/** Founder 2026-12-23: which site dimensions are shown. */
export const DIMENSION_KIND_LABELS: Readonly<Record<DimensionKind, string>> = { heads: "Between heads", walls: "To walls", pipes: "Pipes" };
export const CHOOSE_DIMENSIONS_HINT = "Click a dimension to switch it off; those switched off are faint, click one to switch it on again. Esc to stop.";
export const ADD_HEAD_LINE_HINT =
  "Draw a line in a room where a row of heads should run (along the lights, say). A line across it marks where heads go along the row. Auto place heads then follows the lines. Esc to stop.";
const HEADS_EDIT = "Drag a head to move it; Delete removes the one under the pointer, or the last one added. Esc to stop.";
export const ADD_HEAD_HINTS: Readonly<Record<SprinklerWay, string>> = {
  heads: `Click to add a head; its circle is half the maximum spacing. ${HEADS_EDIT}`,
  flexi: `Click beside the pipe to add a head on its own flexi, or click a head that is there to join it. ${HEADS_EDIT}`,
  exposed: `Click on the pipe to add a head to it. ${HEADS_EDIT}`,
  auto: `Click to add a head; a pipe drawn past the heads then connects them all. ${HEADS_EDIT}`,
};
const PIPE_EDIT = "Drag an end later to make it longer or shorter. Esc to stop.";
/** Heads alone have no pipe. */
export const ADD_PIPE_HINTS: Readonly<Record<SprinklerWay, string | null>> = {
  heads: null,
  flexi: `Click its start, stretch it and click its end; then add the heads beside it. ${PIPE_EDIT}`,
  exposed: `Click its start, stretch it and click its end; heads come up along it at the head spacing. ${PIPE_EDIT}`,
  auto: `Click its start, stretch it past the heads and click its end; those near it are connected as you go. ${PIPE_EDIT}`,
};

export const TO_WALLS_HINT =
  "Guesses the walls from the drawing's lines and adds the distances from the selected heads (or all of the page's) to them, red when over the maximum. Check each one: drag an end that is wrong onto the right line, or outline the room instead.";
/** Why To walls is off. */
export const TO_WALLS_NEEDS_HEADS = "Add a head first: To walls measures from the heads on this page";
/** Founder 2026-12-30: measured on the firm's own sheets, the walls found are often not the right ones, so the figures say they are a guess for as long as they are there. */
export const WALLS_GUESS_NOTE = "To walls distances are a guess from the drawing's lines. Check each one before you print: drag an end that is wrong onto the right line, or outline the room to measure to its walls.";
/** What Auto connect joins heads by (founder 2026-12-23). */
export const PIPE_JOIN_OPTIONS: readonly { value: PipeJoin; label: string }[] = [
  { value: "flexi", label: "Flexi (curved)" },
  { value: "branch", label: "Branch (straight)" },
];
export const CONNECT_NOTES: Readonly<Record<"flexi" | "auto", string>> = {
  flexi: "A head added this near the pipe gets a flexi to it. Drag a head away to take it off.",
  auto: "Heads this near the pipe are connected to it. Drag a head away to take it off.",
};

/** Story 9.10 (UX-DR24): the re-run confirmation's title, e.g. "Re-place 2 zones, keep 3 edited heads". */
export function replaceTitle(s: PlaceScope): string {
  return `Re-place ${plural(s.replaced, "room")}${s.kept > 0 ? `, keep ${plural(s.kept, "edited head")}` : ""}`;
}

export function replaceDescription(s: PlaceScope): string {
  const fresh = s.zones - s.replaced;
  return [
    `Heads the engine placed in ${s.replaced === 1 ? "this room are" : "these rooms are"} removed and placed again.`,
    s.kept > 0 ? `Heads you moved or added stay where they are, and the engine places around them.` : "",
    fresh > 0 ? `${plural(fresh, "room")} without heads ${fresh === 1 ? "is" : "are"} placed too.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

const INFEASIBLE_CODES: ReadonlySet<ZoneErrorCard["code"]> = new Set(["NO_ADMISSIBLE_REGION", "UNCOVERABLE_PIECE", "INVALID_ZONE"]);

const metres = (m: number) => `${Number(m.toFixed(2))} m`;

/** The hazard classes the designer chooses from; Custom: with figures of their own (founder 2026-12-30). */
const HAZARD_OPTIONS = [...HAZARDS, CUSTOM].map((h) => ({ value: h, label: h }));

const circleText = (rule: HazardRule) => `Circle ${metres(circleRadiusMm(rule) / 1000)} radius`;

/** The figures a head is laid out by, under the hazard class: "Circle 2 m radius · max spacing 4 m · max 2 m to walls · max 12 m² per head". */
export function headFiguresText(rule: HazardRule): string {
  return `${circleText(rule)} · max spacing ${metres(rule.Smax)} · max ${metres(rule.Wmax)} to walls · max ${Number(rule.Amax.toFixed(2))} m² per head`;
}

/**
 * Why the check reaches farther than the circle on the drawing (design review 2026-12-30: 2.3 m drawn,
 * 3.24 m in the report): the point between four heads at the maximum spacing lies outside every circle.
 */
export function reachText(rcMm: number): string {
  return `Covered here means within ${metres(rcMm / 1000)} of a head: the middle of four heads laid out at the maximum, which is outside the circles drawn.`;
}

/** What the head spacing (mm) along a pipe means for the class: a rule it breaks, else how far away the next pipe may be. */
export function pipeSpacingText(rule: HazardRule, spacingMm: number): { text: string; bad: boolean } {
  const s = spacingMm / 1000;
  if (s > rule.Smax + 1e-6) return { text: `Over the maximum spacing of ${metres(rule.Smax)}`, bad: true };
  if (s < rule.Smin - 1e-6) return { text: `Under the minimum spacing of ${metres(rule.Smin)}`, bad: true };
  return { text: `Next pipe: at most ${metres(Math.floor(rowSpacingLimit(rule, s) * 1000) / 1000)} away`, bad: false };
}

let sinksWired = false;
/** A run from the panel is saved and reported through the server actions. */
function wireSinks(): void {
  if (sinksWired) return;
  sinksWired = true;
  setRunSinks(serverRunSinks);
}

function userUnitOf(pages: readonly { userUnit?: number }[], pageIndex: number): number {
  const u = pages[pageIndex]?.userUnit;
  return u && u > 0 ? u : 1;
}

/** Shows the zone and selects it (a tool in use gives way to Select). */
function revealZone(z: ZoneMarkup, pageIndex: number): void {
  if (viewerStore.getState().tool !== "select") setTool("select");
  viewerCommands.revealMarkup(pageIndex, markupBounds(z));
  setSelection([z.id]);
}

/** Gives the zone `use` and the hazard class the mapping gives that use now (also for the use it already has). */
function setUse(documentId: string, z: ZoneMarkup, use: string, map: UseHazardMap): void {
  const after = withUse(z, use, map);
  if (after.zone.use === z.zone.use && after.zone.hazard === z.zone.hazard) return;
  executeOp({ kind: "markups.update", documentId, before: [z], after: [after] }, CHANGE_USE);
}

function setHoleTag(documentId: string, z: ZoneMarkup, index: number, tag: HoleTag, calibration: Calibration | null, userUnit: number): void {
  const after = withHoleTag(z, index, tag, calibration, userUnit);
  if (after === z) return;
  executeOp({ kind: "markups.update", documentId, before: [z], after: [after] }, CHANGE_HOLE_TAG);
}

/** A button of the panel with what it does in a tooltip. While it is off it stays focusable, so the tooltip can say why. */
function PanelButton({ tip, off, onClick, ...props }: Omit<ButtonProps, "size" | "disabled" | "title"> & { tip: string; off?: boolean }) {
  return (
    <Tooltip content={tip}>
      <Button size="sm" aria-disabled={off || undefined} onClick={off ? undefined : onClick} {...props} />
    </Tooltip>
  );
}

/** Founder 2026-12-23: the site dimensions, all of them, by kind, one by one, or those of the selected heads and pipes. `any`: there is something to measure. */
function DimensionControls({ documentId, pageIndex, selected, any }: { documentId: string; pageIndex: number; selected: boolean; any: boolean }) {
  const { on, kinds } = useStore(headDimensionsStore, (s) => s);
  const tool = useStore(viewerStore, (s) => s.tool);
  const choosing = useStore(dimensionPickStore, (s) => s.dimensions === true) && tool === "stamp";
  return (
    <div className="flex flex-col gap-2" role="group" aria-label="Site dimensions" data-testid="dimension-controls">
      <div className="flex flex-wrap items-center gap-2">
        <PanelButton aria-pressed={on} onClick={() => setHeadDimensionsOn(!on)} tip={DIMENSIONS_HINT} data-testid="head-dimensions">
          <Ruler size={14} aria-hidden="true" />
          Measure
        </PanelButton>
        {on && any ? (
          <PanelButton variant={choosing ? "primary" : "secondary"} aria-pressed={choosing} onClick={() => (choosing ? setTool("select") : armDimensionPick())} tip={CHOOSE_DIMENSIONS_HINT} data-testid="choose-dimensions">
            <MousePointerClick size={14} aria-hidden="true" />
            Choose
          </PanelButton>
        ) : null}
      </div>
      {on && any ? (
        <>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {DIMENSION_KINDS.map((k) => (
              <Checkbox key={k} label={DIMENSION_KIND_LABELS[k]} checked={kinds[k]} onCheckedChange={(v) => setDimensionKind(k, v === true)} />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={selected ? "Dimensions of the selection" : "Dimensions of this page"}>
            <Button size="sm" variant="secondary" onClick={() => switchDimensions("show", documentId, pageIndex)}>
              {selected ? "Show selected" : "Show all"}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => switchDimensions("hide", documentId, pageIndex)}>
              {selected ? "Hide selected" : "Hide all"}
            </Button>
            {selected ? (
              <Button size="sm" variant="secondary" onClick={() => switchDimensions("only", documentId, pageIndex)}>
                Only selected
              </Button>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}

export function SprinklerPanel({ emptyText }: { emptyText: string }) {
  const shown = useStore(viewerStore, hasDocument);
  const documentId = useStore(viewerStore, (s) => s.documentId);
  const pageIndex = useStore(viewerStore, (s) => s.pageIndex);
  const pages = useStore(viewerStore, (s) => s.pages);
  const calibrations = useStore(viewerStore, (s) => s.calibrations);
  const markups = useStore(editorStore, (s) => markupsOf(s, documentId));
  const selected = useStore(editorStore, (s) => s.selection.ids);
  const armed = useStore(zoneDrawStore, (s) => s.tool);
  const tool = useStore(viewerStore, (s) => s.tool);
  const map = useStore(useMapStore, (s) => s.map);
  const mapSource = useStore(useMapStore, (s) => s.source);
  const rules = useStore(rulesStore, (s) => s.rules);
  const run = useStore(placeRunStore, (s) => s);
  const checks = useStore(zoneCheckStore, (s) => s.reports);
  const focus = useStore(zoneCheckStore, (s) => s.focus);
  const coverageOn = useStore(coverageStore, (s) => s.on);
  const coverageShape = useStore(coverageStore, (s) => s.shape);
  const addingHeads = useStore(headPlaceStore, (s) => s.heads) && tool === "stamp";
  const addingGuides = useStore(guideDrawStore, (s) => s.on) && tool === "line";
  const addingPipes = useStore(pipeDrawStore, (s) => s.on) && tool === "line";
  const pipeSettings = useStore(pipeSettingsStore, (s) => s);
  const newHazard = useStore(headHazardStore, (s) => s.hazard);
  const { way, open: wayOpen } = useStore(sprinklerWayStore, (s) => s);
  const [confirm, setConfirm] = useState<PlaceScope | null>(null);
  const [autoPlace] = useState(autoPlaceShown);

  // Story 9.3: the mapping is read once per session (the built-in one until then).
  useEffect(() => {
    void loadUseMap(getUseHazardMap);
    // Story 10.13: so are the rule figures in use (the newest verified version).
    void loadRules(getRuleSetInUse);
    // Story 9.10: zones are checked again whenever their heads change.
    startLiveCheck();
    // Founder 2026-12-30: the next time it is opened it starts from the four ways again.
    return listSprinklerWays;
  }, []);

  const pageId = documentId ? pageIdOf(documentId, pageIndex) : null;
  const calibration = pageId ? (calibrations[pageId] ?? null) : null;
  const userUnit = userUnitOf(pages, pageIndex);
  const zones = useMemo(() => markups.filter((m): m is ZoneMarkup => isZone(m) && m.pageId === pageId), [markups, pageId]);

  if (!shown || !documentId) {
    return (
      <div className="flex flex-col gap-1 p-3 text-ws-md">
        <p>{emptyText}</p>
      </div>
    );
  }
  if (!calibration) {
    return (
      <div className="flex flex-col items-start gap-2 p-3 text-ws-md" data-testid="sprinkler-calibrate-first">
        <p className="font-semibold">{CALIBRATE_FIRST}</p>
        <p className="text-ws-sm text-muted">{CALIBRATE_FIRST_HINT}</p>
        <Button variant="primary" size="sm" onClick={openCalibrate}>
          <Ruler size={14} aria-hidden="true" />
          Calibrate
        </Button>
      </div>
    );
  }

  const zoneIds = new Set(zones.map((z) => z.id));
  const checklist = zoneChecklist(zones, map, markups.some((m) => isHead(m) && m.head.zoneId !== undefined && zoneIds.has(m.head.zoneId)));
  const selectedZones = zones.filter((z) => selected.includes(z.id)).length;
  // The class of the selected rooms and the selected heads that are in none ("": mixed), else the one new heads get.
  const chosen = new Set([
    ...freeHeads(markups)
      .filter((h) => selected.includes(h.id))
      .map((h) => h.head.hazard),
    ...zones.filter((z) => selected.includes(z.id)).flatMap((z) => zoneHazard(z, map) ?? []),
  ]);
  const shownHazard: HazardClass | "" = chosen.size === 0 ? newHazard : chosen.size === 1 ? [...chosen][0] : "";
  // The spacing heads come up at along a pipe drawn now (the class's maximum unless one was set).
  const pipeRule = ruleFor(rules, shownHazard || newHazard);
  // Founder's review 2026-12-30: with a head of another class selected, what is added next takes the class shown here.
  const withShownClass = (start: () => void) => () => {
    if (shownHazard) setNewHeadHazard(shownHazard);
    start();
  };
  const spacing = pipeSettings.spacing ?? pipeRule.Smax * 1000;
  const spacingNote = pipeSpacingText(pipeRule, spacing);
  // What pipes join heads by: the selected pipes' ("": mixed), else what one drawn now does.
  const connects = markups.filter(isPipe).flatMap((p) => (selected.includes(p.id) && p.pipe.connect ? [p.pipe.connect] : []));
  const joins = new Set(connects.map((c) => c.kind));
  const pipeJoin: PipeJoin | "" = joins.size === 0 ? pipeSettings.join : joins.size === 1 ? [...joins][0] : "";
  const reach = connects[0]?.reach ?? pipeSettings.reach;
  const headsHere = markups.some((m) => isHead(m) && m.pageId === pageId);
  const pipesHere = markups.some((m) => isPipe(m) && m.pageId === pageId);
  const guessedWalls = markups.some((m) => isWallDimension(m) && m.pageId === pageId);
  const dimensionedSelected = markups.some((m) => m.pageId === pageId && selected.includes(m.id) && (isHead(m) || isPipe(m) || isWallDimension(m)));
  const running = run.status === "running";
  const polygonOn = armed === "area" && tool === "area";
  const rectangleOn = armed === "rectangle" && tool === "rectangle";
  const current = zones.find((z) => selected.includes(z.id)) ?? null;
  // Story 9.11: a zone the engine could not place is infeasible (until a check of its heads says otherwise).
  const infeasible = new Set(run.errors.filter((e) => INFEASIBLE_CODES.has(e.code)).map((e) => e.zoneId));
  const statusOf = (id: string) => zoneStatus(checks[id] ?? null, infeasible.has(id) && !checks[id]);

  const chooseWay = (next: SprinklerWay) => {
    setSprinklerWay(next);
    // Measured as it is laid out, unless the designer switched that off.
    showHeadDimensions();
    // The tool that way needs next is in hand at once.
    const flexiPipeHere = markups.some((m) => isPipe(m) && m.pageId === pageId && m.pipe.connect?.each);
    const head = next === "heads" || (next === "flexi" && flexiPipeHere) || (next === "auto" && !headsHere);
    if (head) armHeadPlace();
    else armPipeDraw();
  };
  const announcer = <StatusAnnouncer statuses={zones.map((z) => ({ id: z.id, name: z.zone.name, status: statusOf(z.id) }))} />;

  // Story 9.12 (FR78): always shown at the foot of the panel.
  const advisory = (
    <p className="flex items-start gap-1.5 border-t border-border p-3 text-ws-xs text-muted" data-testid="advisory-notice">
      <Info size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
      {ADVISORY_NOTICE}
    </p>
  );

  if (!wayOpen || !way) {
    return (
      <div className="flex h-full min-h-0 flex-col" data-testid="sprinkler-panel">
        <div className="min-h-0 flex-1 overflow-y-auto">
          <WayList onChoose={chooseWay} />
        </div>
        {announcer}
        {advisory}
      </div>
    );
  }

  const headTool = (
    <PanelButton key="head" variant={addingHeads ? "primary" : "secondary"} aria-pressed={addingHeads} onClick={withShownClass(armHeadPlace)} tip={ADD_HEAD_HINTS[way]} data-testid="add-head">
      <CirclePlus size={14} aria-hidden="true" />
      Head
    </PanelButton>
  );
  const pipeTip = ADD_PIPE_HINTS[way];
  const pipeTool = pipeTip ? (
    <PanelButton key="pipe" variant={addingPipes ? "primary" : "secondary"} aria-pressed={addingPipes} onClick={withShownClass(armPipeDraw)} tip={pipeTip} data-testid="add-pipe">
      <Waypoints size={14} aria-hidden="true" />
      Pipe
    </PanelButton>
  ) : null;

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="sprinkler-panel">
      <WayHeader key={way} way={way} />
      {/* The tools, the rooms and their report scroll as one; the advisory notice stays below them. */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <section className="flex flex-col gap-2 p-3" aria-label="Sprinkler tools">
          {/* In the order that way takes them. */}
          <div className="flex flex-wrap items-center gap-2">{way === "auto" || way === "heads" ? [headTool, pipeTool] : [pipeTool, headTool]}</div>
          <DimensionControls documentId={documentId} pageIndex={pageIndex} selected={dimensionedSelected} any={headsHere || pipesHere} />
          <div className="flex flex-wrap items-center gap-2">
            <PanelButton off={!headsHere} onClick={() => measureToWalls(documentId, pageIndex)} tip={headsHere ? TO_WALLS_HINT : TO_WALLS_NEEDS_HEADS} data-testid="to-walls">
              <MoveHorizontal size={14} aria-hidden="true" />
              To walls
            </PanelButton>
            <span className="text-ws-sm text-muted">a guess: check it</span>
          </div>
          {guessedWalls ? (
            <p className="flex items-start gap-1.5 text-ws-sm text-warning-text" data-testid="walls-guess">
              <TriangleAlert size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
              {WALLS_GUESS_NOTE}
            </p>
          ) : null}
        </section>
        <section className="flex flex-col gap-2 border-t border-border p-3" aria-label="Sprinkler settings">
          <p className="text-ws-sm font-semibold">Settings</p>
          <Select
            label="Hazard class"
            value={shownHazard && hazardName(shownHazard)}
            placeholder="Mixed"
            onValueChange={(v) => chooseHeadHazard(v === CUSTOM ? rememberedCustom() : (v as Hazard), documentId)}
            options={HAZARD_OPTIONS}
          />
          {shownHazard && isCustom(shownHazard) ? <CustomFigures hazard={shownHazard} onChange={(h) => chooseHeadHazard(h, documentId)} /> : null}
          {shownHazard ? (
            <p className="text-ws-sm text-muted" data-testid="head-figures">
              {isCustom(shownHazard) ? `${circleText(pipeRule)}. ${CUSTOM_NOTE}` : headFiguresText(pipeRule)}
            </p>
          ) : null}
          {way === "auto" ? (
            <Select
              label="Connect by"
              value={pipeJoin}
              placeholder="Mixed"
              onValueChange={(v) => choosePipeJoin({ join: v as PipeJoin }, documentId)}
              options={PIPE_JOIN_OPTIONS.map((o) => ({ ...o }))}
            />
          ) : null}
          {way === "flexi" || way === "auto" ? (
            <div className="flex flex-col gap-1" role="group" aria-label="Heads a pipe connects" data-testid="connect-settings">
              <NumberField kind="length" unit="mm" label="Connect within" value={reach} min={MIN_REACH_MM} max={MAX_REACH_MM} step={50} onValueChange={(mm) => choosePipeJoin({ reach: mm }, documentId)} />
              <p className="text-ws-sm text-muted">{CONNECT_NOTES[way]}</p>
            </div>
          ) : null}
          {way === "exposed" ? (
            <div className="flex flex-col gap-1" role="group" aria-label="Heads along a pipe" data-testid="pipe-settings">
              <NumberField
                kind="length"
                unit="mm"
                label="Head spacing"
                value={spacing}
                min={MIN_SPACING_MM}
                max={MAX_SPACING_MM}
                step={50}
                onValueChange={(mm) => setPipeSettings({ spacing: Math.abs(mm - pipeRule.Smax * 1000) < 0.5 ? null : mm })}
              />
              <NumberField kind="length" unit="mm" label="First head at" value={pipeSettings.first} min={0} max={MAX_SPACING_MM} step={50} onValueChange={(first) => setPipeSettings({ first })} />
              <p className={cx("text-ws-sm", spacingNote.bad ? "text-danger" : "text-muted")} data-testid="pipe-figures">
                {spacingNote.text}
              </p>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Coverage overlay" data-testid="coverage-controls">
            <PanelButton aria-pressed={coverageOn} onClick={() => setCoverageOn(!coverageOn)} tip={COVERAGE_HINT}>
              {coverageOn ? <Eye size={14} aria-hidden="true" /> : <EyeOff size={14} aria-hidden="true" />}
              Coverage
            </PanelButton>
            <Button
              size="sm"
              className="px-2!"
              variant="ghost"
              aria-pressed={coverageShape === "circle"}
              disabled={!coverageOn}
              onClick={() => setCoverageShape("circle")}
            >
              Circle
            </Button>
            <Button
              size="sm"
              className="px-2!"
              variant="ghost"
              aria-pressed={coverageShape === "square"}
              disabled={!coverageOn}
              onClick={() => setCoverageShape("square")}
            >
              Square
            </Button>
          </div>
        </section>
        <section className={cx("flex flex-col gap-2 border-t border-border px-3 pt-3", zones.length === 0 ? "pb-3" : "pb-1")} aria-label="Rooms">
          <p className="text-ws-sm font-semibold">Rooms</p>
          {/* A room's outline is where the sure distances to its walls come from. */}
          <div className="flex items-center gap-2" role="group" aria-label="Outline a room">
            <PanelButton className="px-2!" variant={rectangleOn ? "primary" : "secondary"} aria-pressed={rectangleOn} aria-label="Rectangle room" onClick={() => armZoneDraw("rectangle")} tip={RECTANGLE_ZONE_HINT}>
              <Square size={14} aria-hidden="true" />
              Rectangle
            </PanelButton>
            <PanelButton className="px-2!" variant={polygonOn ? "primary" : "secondary"} aria-pressed={polygonOn} aria-label="Polygon room" onClick={() => armZoneDraw("area")} tip={POLYGON_ZONE_HINT}>
              <Pentagon size={14} aria-hidden="true" />
              Polygon
            </PanelButton>
          </div>
          {zones.length === 0 ? (
            <p className="text-ws-sm text-muted" data-testid="zones-empty">
              {NO_ZONES} {ROOM_CHECK_HINT}
            </p>
          ) : null}
          {autoPlace ? (
            <>
              <FirstUseTip id="sprinkler-zones">{ZONES_TIP}</FirstUseTip>
              <ul className="flex gap-3 text-ws-sm" aria-label="4541 checklist" data-testid="sprinkler-checklist">
                <ChecklistItem label="Rooms" done={checklist.zones} />
                <ChecklistItem label="Uses" done={checklist.uses} />
                <ChecklistItem label="Heads" done={checklist.heads} />
              </ul>
            </>
          ) : null}
          {autoPlace || running ? (
            <div className="flex flex-wrap items-center gap-2">
              {autoPlace ? (
                <>
                  <PanelButton
                    variant="primary"
                    off={zones.length === 0 || running}
                    onClick={() => {
                      // Story 9.10: a re-run on zones that hold heads says what it replaces and keeps first.
                      const scope = placeScope();
                      if (scope && scope.replaced > 0) return setConfirm(scope);
                      wireSinks();
                      void placeHeads({ map });
                    }}
                    tip={PLACE_HEADS_HINT}
                    data-testid="place-heads"
                  >
                    <CircleDot size={14} aria-hidden="true" />
                    {selectedZones > 0 ? `Auto place heads (${selectedZones} selected)` : "Auto place heads"}
                  </PanelButton>
                  <PanelButton
                    variant={addingGuides ? "primary" : "secondary"}
                    aria-pressed={addingGuides}
                    off={zones.length === 0}
                    onClick={armGuideDraw}
                    tip={ADD_HEAD_LINE_HINT}
                    data-testid="add-head-line"
                  >
                    <Minus size={14} aria-hidden="true" />
                    Add head line
                  </PanelButton>
                </>
              ) : null}
              {running ? (
                <Button size="sm" variant="secondary" onClick={cancelPlaceHeads}>
                  <X size={14} aria-hidden="true" />
                  Cancel
                </Button>
              ) : null}
            </div>
          ) : null}
          <RunStatus />
          {confirm ? (
            <AlertDialog
              open
              onOpenChange={(open) => {
                if (!open) setConfirm(null);
              }}
              title={replaceTitle(confirm)}
              description={replaceDescription(confirm)}
              actionLabel={replaceTitle(confirm).split(",")[0]}
              onAction={() => {
                setConfirm(null);
                wireSinks();
                void placeHeads({ map });
              }}
            />
          ) : null}
        </section>
        {run.errors.length > 0 ? (
          <ul className="flex flex-col gap-2 border-t border-border p-3" aria-label="Rooms not placed" data-testid="place-errors">
            {run.errors.map((e) => (
              <ErrorCard key={`${e.zoneId}:${e.code}`} card={e} onShow={() => showError(e, zones, pageIndex)} />
            ))}
          </ul>
        ) : null}
        {zones.length === 0 ? null : (
          <ul className="max-h-60 overflow-y-auto pb-2" aria-label="Rooms" data-testid="zone-list">
            {zones.map((z) => (
              <ZoneRow
                key={z.id}
                zone={z}
                selected={selected.includes(z.id)}
                areaText={formatZoneArea(zoneAreaM2(z, calibration, userUnit))}
                map={map}
                status={statusOf(z.id)}
                detail={(checks[z.id]?.flags ?? []).slice(0, 4).map((f) => f.message).join(" · ")}
                documentId={documentId}
                pageIndex={pageIndex}
              />
            ))}
          </ul>
        )}
        {announcer}
        {current && checks[current.id] ? <ZoneReport zone={current} report={checks[current.id]} hazard={zoneHazard(current, map)} focus={focus} /> : null}
        {current ? (
          <ZoneFiguresPanel zone={current} map={map} source={mapSource} documentId={documentId} rules={rules} placed={placedWith(headsOfZone(markups, current.id))} />
        ) : null}
        {current && (current.holes?.length ?? 0) > 0 ? (
          <div className="flex flex-col gap-2 border-t border-border p-3" data-testid="zone-holes">
            <p className="text-ws-sm font-semibold">Holes in {current.zone.name}</p>
            {(current.holes ?? []).map((_, i) => (
              <Select
                key={i}
                label={`Hole ${i + 1}`}
                value={holeTagOf(current, i, calibration, userUnit)}
                onValueChange={(v) => setHoleTag(documentId, current, i, v as HoleTag, calibration, userUnit)}
                options={HOLE_TAGS.map((t) => ({
                  value: t,
                  label: HOLE_TAG_LABELS[t],
                }))}
              />
            ))}
          </div>
        ) : null}
      </div>
      {advisory}
    </div>
  );
}

/** Shows where a zone failed (the offending area when the engine gave one, else the zone) and selects the zone. */
function showError(e: ZoneErrorCard, zones: readonly ZoneMarkup[], pageIndex: number): void {
  const z = zones.find((x) => x.id === e.zoneId);
  if (!z) return;
  if (e.where.length === 0) {
    revealZone(z, pageIndex);
    return;
  }
  const xs = e.where.map((p) => p.x);
  const ys = e.where.map((p) => p.y);
  if (viewerStore.getState().tool !== "select") setTool("select");
  viewerCommands.revealMarkup(pageIndex, { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) });
  setSelection([z.id]);
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Progress while placing, then the outcome, in a polite live region. */
function RunStatus() {
  const run = useStore(placeRunStore, (s) => s);
  let text = "";
  if (run.status === "running") text = run.total > 0 ? `Placing room ${Math.min(run.done + 1, run.total)} of ${run.total}…` : "Placing…";
  else if (run.status === "done") text = `${plural(run.heads, "head")} placed in ${plural(run.total, "room")}.`;
  else if (run.status === "cancelled") text = `Stopped: ${plural(run.heads, "head")} placed in ${run.done} of ${plural(run.total, "room")}.`;
  else if (run.status === "failed") text = "Placement stopped: the engine failed.";
  return (
    <div className="flex flex-col gap-1">
      {run.status === "running" ? (
        <div
          role="progressbar"
          aria-label="Placing heads"
          aria-valuemin={0}
          aria-valuemax={run.total}
          aria-valuenow={run.done}
          className="h-1 w-full overflow-hidden rounded-sm bg-surface-3"
        >
          <div className="h-full bg-accent" style={{ width: `${run.total ? (100 * run.done) / run.total : 0}%` }} />
        </div>
      ) : null}
      <p className="text-ws-sm text-muted" aria-live="polite" data-testid="place-status">
        {text}
      </p>
      {run.status === "done" && run.alignedExtra > 0 ? (
        <p className="text-ws-sm text-muted" data-testid="place-aligned">
          {plural(run.alignedExtra, "head")} more than the fewest possible, to keep rows in line.
        </p>
      ) : null}
    </div>
  );
}

function ErrorCard({ card, onShow }: { card: ZoneErrorCard; onShow: () => void }) {
  return (
    <li className="flex flex-col gap-1 rounded-sm border border-danger p-2 text-ws-sm" data-testid="place-error">
      <p className="flex items-center gap-1 font-semibold text-danger">
        <TriangleAlert size={14} aria-hidden="true" />
        {card.zoneName}: not placed
      </p>
      <p>{card.reason}</p>
      <p className="text-muted">{card.suggestion}</p>
      <div>
        <Button size="sm" variant="secondary" onClick={onShow}>
          Show in drawing
        </Button>
      </div>
    </li>
  );
}

function ChecklistItem({ label, done }: { label: string; done: boolean }) {
  return (
    <li className={cx("flex items-center gap-1", done ? "text-text" : "text-muted")} data-done={done}>
      {done ? <Check size={14} aria-hidden="true" className="text-success" /> : <Square size={14} aria-hidden="true" />}
      <span>{label}</span>
      <span className="sr-only">{done ? "done" : "to do"}</span>
    </li>
  );
}

type ZoneRowProps = {
  zone: ZoneMarkup;
  selected: boolean;
  areaText: string;
  map: UseHazardMap;
  status: ZoneStatus | null;
  /** The first rule breaks, for the badge's tooltip. */
  detail: string;
  documentId: string;
  pageIndex: number;
};

/**
 * A zone in the list. Memoised (Story 9.13): during a Place heads run the panel's state
 * changes with every zone placed and every report, and re-rendering every row's use list each
 * time cost more than the engine on a large floor (45 zones: 1.7 s to the status line, 0.7 s
 * with this). A row renders again only when something it shows changed.
 */
const ZoneRow = memo(function ZoneRow({
  zone,
  selected,
  areaText,
  map,
  status,
  detail,
  documentId,
  pageIndex,
}: ZoneRowProps) {
  const onSelect = () => revealZone(zone, pageIndex);
  const onUse = (use: string) => {
    // The use it already has stays as classed; Change to … in the figures applies today's mapping.
    if (use !== zone.zone.use) setUse(documentId, zone, use, map);
  };
  const hazard = zoneHazard(zone, map);
  return (
    <li data-testid="zone-row" data-selected={selected} className={cx("flex flex-col gap-1 px-3 py-1.5", selected ? "bg-accent-soft text-text" : "hover:bg-surface-3")}>
      <button
        type="button"
        aria-pressed={selected}
        onClick={onSelect}
        className="flex w-full items-center gap-2 rounded-sm text-left text-ws-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <LandPlot size={14} aria-hidden="true" className="shrink-0" style={{ color: ZONE_COLOR }} />
        <span className="min-w-0 flex-1 truncate">{zone.zone.name}</span>
        {status ? <StatusBadge status={status} detail={detail} /> : null}
        <span className="shrink-0 text-right tabular-nums text-ws-sm">{areaText}</span>
      </button>
      <div className="flex items-center gap-2 pl-6">
        <div className="min-w-0 flex-1">
          <Select
            label={`Use of ${zone.zone.name}`}
            labelHidden
            value={zone.zone.use}
            onValueChange={onUse}
            options={useOptions(map, zone.zone.use, zone.zone.hazard ?? null).map((o) => ({ value: o.use, label: o.hazard ? `${o.use} (${hazardName(o.hazard)})` : `${o.use} (not mapped)` }))}
          />
        </div>
        <Tooltip content={hazard ? `Hazard class ${hazardName(hazard)}` : "Use not in the mapping"}>
          <span className={cx("shrink-0 rounded-sm border px-1 text-ws-sm font-semibold", hazard ? "border-border" : "border-warning text-warning-text")} data-testid="hazard-chip">
            {hazard ? hazardName(hazard) : "?"}
          </span>
        </Tooltip>
      </div>
    </li>
  );
}, sameRow);

/** The same row to show: the status is compared by what it says (it is built anew on each render). */
function sameRow(a: ZoneRowProps, b: ZoneRowProps): boolean {
  return (
    a.zone === b.zone &&
    a.selected === b.selected &&
    a.areaText === b.areaText &&
    a.map === b.map &&
    a.detail === b.detail &&
    a.documentId === b.documentId &&
    a.pageIndex === b.pageIndex &&
    a.status?.kind === b.status?.kind &&
    a.status?.count === b.status?.count &&
    a.status?.text === b.status?.text
  );
}

/**
 * Story 9.10 / 9.11 (UX-DR24): a zone's status in the list, with an icon and text: ✓, ⚠ n
 * (warnings), ✕ n (rule breaks) or Infeasible; the first breaks are its tooltip.
 */
function StatusBadge({ status, detail }: { status: ZoneStatus; detail: string }) {
  const Icon = status.kind === "error" ? X : status.kind === "warning" ? TriangleAlert : status.kind === "infeasible" ? Ban : Check;
  const tone = status.kind === "error" || status.kind === "infeasible" ? "text-danger" : status.kind === "warning" ? "text-warning-text" : "text-success";
  return (
    <Tooltip content={detail ? `${status.text}: ${detail}` : status.text}>
      <span className={cx("flex shrink-0 items-center gap-0.5 text-ws-sm font-semibold tabular-nums", tone)} data-testid="zone-check" data-tone={status.kind}>
        <Icon size={12} aria-hidden="true" />
        {status.kind === "infeasible" ? status.text : status.count > 0 ? status.count : null}
        {status.kind === "infeasible" ? null : <span className="sr-only">{status.text}</span>}
      </span>
    </Tooltip>
  );
}

/** Story 9.11 (FR77): the selected zone's report: its figures against the limits and its rule breaks; nothing here blocks anything. */
function ZoneReport({ zone, report, hazard, focus }: { zone: ZoneMarkup; report: OracleReport; hazard: HazardClass | null; focus: FlagRef | null }) {
  const rows = reportRows(report, hazard);
  const breaks = ruleBreaks(report);
  // What the check calls covered, said where something is not.
  const reach = breaks.some((b) => b.flag.code === "UNCOVERED" || (b.flag.code === "WALL_DIST" && !Number.isFinite(b.flag.value))) ? report.figures.Rc : null;
  const focusedRef = useRef<HTMLButtonElement | null>(null);
  const focusedIndex = focus?.zoneId === zone.id ? focus.index : null;
  useEffect(() => {
    // A marker clicked on the canvas brings its row into view.
    focusedRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [focusedIndex]);
  return (
    // Story 9.13: it takes focus, so a keyboard user can scroll the panel to it and through it with the arrows.
    <section
      className="flex flex-col gap-1 border-t border-border p-3 text-ws-sm"
      aria-label={`Report for ${zone.zone.name}`}
      tabIndex={0}
      data-testid="zone-report"
    >
      <p className="font-semibold">Report · {zone.zone.name}</p>
      <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5">
        {rows.map((r) => (
          <div key={r.key} className="contents" data-testid={`report-${r.key}`}>
            <dt className="text-muted">{r.label}</dt>
            <dd className={cx("text-right tabular-nums", r.ok ? "" : "font-semibold text-danger")}>{r.value}</dd>
          </div>
        ))}
      </dl>
      {breaks.length === 0 ? (
        <p className="flex items-center gap-1 text-success" data-testid="report-pass">
          <Check size={14} aria-hidden="true" />
          No rule breaks.
        </p>
      ) : (
        <ul className="flex flex-col gap-0.5" aria-label="Rule breaks" data-testid="rule-breaks">
          {breaks.map((b) => {
            const current = focusedIndex === b.index;
            const Icon = b.flag.severity === "error" ? X : TriangleAlert;
            return (
              <li key={b.index}>
                <button
                  type="button"
                  ref={current ? focusedRef : undefined}
                  aria-current={current ? "true" : undefined}
                  onClick={() => revealFlag({ zoneId: zone.id, index: b.index })}
                  className={cx(
                    "flex w-full flex-col items-start rounded-sm px-1 py-0.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                    current ? "bg-accent-soft" : "hover:bg-surface-3",
                  )}
                  data-testid="rule-break"
                >
                  <span className={cx("flex items-center gap-1 font-semibold", b.flag.severity === "error" ? "text-danger" : "text-warning-text")}>
                    <Icon size={12} aria-hidden="true" />
                    <span className="sr-only">{b.flag.severity === "error" ? "Rule break:" : "Warning:"}</span>
                    {b.label}
                  </span>
                  <span className="text-muted">{b.flag.message}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {reach ? (
        <p className="text-muted" data-testid="report-reach">
          {reachText(reach)}
        </p>
      ) : null}
    </section>
  );
}

const statusKey = (s: ZoneStatus | null) => (s ? `${s.kind}${s.count}` : "");

/** Story 9.11: zone status changes, said once they settle (a drag would otherwise say every step). */
function StatusAnnouncer({ statuses }: { statuses: readonly { id: string; name: string; status: ZoneStatus | null }[] }) {
  const [text, setText] = useState("");
  const last = useRef<Map<string, string> | null>(null);
  const latest = useRef(statuses);
  useEffect(() => {
    latest.current = statuses;
  });
  const key = statuses.map((z) => `${z.id}=${statusKey(z.status)}`).join("|");
  useEffect(() => {
    // What the panel showed when it opened is not news.
    last.current = new Map(latest.current.map((z) => [z.id, statusKey(z.status)]));
  }, []);
  useEffect(() => {
    const t = setTimeout(() => {
      const list = latest.current;
      const now = new Map(list.map((z) => [z.id, statusKey(z.status)]));
      const before = last.current ?? new Map<string, string>();
      last.current = now;
      const changed = list.filter((z) => z.status && before.get(z.id) !== now.get(z.id));
      if (changed.length) setText(changed.map((z) => `${z.name}: ${z.status!.text}.`).join(" "));
    }, ANNOUNCE_DELAY_MS);
    return () => clearTimeout(t);
  }, [key]);
  return (
    <p className="sr-only" aria-live="polite" data-testid="zone-status-live">
      {text}
    </p>
  );
}

/**
 * Story 10.13 (A7): which rule figures a zone's heads were placed with, and what to do when
 * those are no longer the figures in use (the check always uses the figures in use).
 */
export function placedWithText(placed: readonly RuleSetRef[], rules: RuleSetRef): string | null {
  if (placed.length === 0) return null;
  const names = placed.map(rulesetLabel);
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const current = placed.every((p) => p.id === rules.id && p.version === rules.version);
  return current
    ? `Heads placed with ${list}.`
    : `Heads placed with ${list}. The figures in use are now ${rulesetLabel(rules)}: the check uses them. Auto place heads again to lay the room out with them.`;
}

function ZoneFiguresPanel({
  zone,
  map,
  source,
  documentId,
  rules,
  placed,
}: {
  zone: ZoneMarkup;
  map: UseHazardMap;
  source: MappingSource;
  documentId: string;
  rules: RuleSet;
  placed: readonly RuleSetRef[];
}) {
  const figures = figuresOf(zoneHazard(zone, map), rules);
  const change = mappingChange(zone, map);
  const placedText = placedWithText(placed, rules);
  const outdated = placed.some((p) => p.id !== rules.id || p.version !== rules.version);
  return (
    <section className="flex flex-col gap-1 border-t border-border p-3 text-ws-sm" aria-label={`Rule figures for ${zone.zone.name}`} data-testid="zone-figures">
      {figures ? (
        <>
          <p className="font-semibold">
            {hazardName(figures.hazard)} · {figures.ruleset}
          </p>
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5">
            {figureRows(figures.rule).map((r) => (
              <div key={r.key} className="contents" data-testid={`figure-${r.key}`}>
                <dt className="text-muted">
                  {r.label} <span className="font-mono">({r.key})</span>
                </dt>
                <dd className="text-right tabular-nums">{r.value}</dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <p className="text-warning-text">{UNMAPPED_USE}</p>
      )}
      {change ? (
        <div className="flex flex-col items-start gap-1" data-testid="zone-kept-class">
          <p>
            {change.now
              ? `This room keeps ${hazardName(change.kept)}, the class ${zone.zone.use} had when it was chosen. The mapping now gives ${zone.zone.use} ${hazardName(change.now)}.`
              : `This room keeps ${hazardName(change.kept)}, the class ${zone.zone.use} had when it was chosen. ${zone.zone.use} is no longer in the mapping.`}
          </p>
          {change.now ? (
            <Button variant="secondary" size="sm" onClick={() => setUse(documentId, zone, zone.zone.use, map)}>
              Change to {hazardName(change.now)}
            </Button>
          ) : null}
        </div>
      ) : null}
      {placedText ? (
        <p className={outdated ? "text-warning-text" : "text-muted"} data-testid="zone-placed-with">
          {placedText}
        </p>
      ) : null}
      <p className="text-muted" data-testid="mapping-source">
        {MAPPING_SOURCE_LABELS[source]} v{map.version}
        {map.verified ? "" : ` (${DRAFT_MAPPING})`}
      </p>
    </section>
  );
}
