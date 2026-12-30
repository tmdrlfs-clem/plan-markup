/**
 * Story 9.8 (FR73): between zone markups (PDF user space points on a calibrated
 * page) and the 4541 engine (mm), and from placed heads back to head markups.
 * Framework-free.
 *
 * A page point is `x · userUnit · xFactor` mm along x and `y · userUnit · yFactor`
 * along y (core/calibration measureLength), so the engine works in real mm
 * and its heads come back to the page through the inverse.
 */
import type { Calibration } from "@/core/calibration/calibration";
import type { DocOp, SimpleDocOp } from "@/core/commands/ops";
import type { Point } from "@/core/markup/geometry";
import type { HeadMeta, Markup, MarkupDevice, MarkupStyle, ZoneMarkup } from "@/core/schema/markup";

import type { EngineZone } from "./engine/site";
import { EXPOSED_HEAD_SYMBOL, HEAD_SYMBOL, type HeadSymbol } from "./head-symbol";
import type { PlacedHead } from "./placer";
import { pointInRegion } from "./placer/geometry";
import type { HazardClass } from "./rules/hazard";
import type { RuleSetRef } from "./rules/rules";
import { holeTagOf, isZone } from "./zone";

/** What a placed head counts as in the legend and the Markups List. */
export const HEAD_DEVICE: MarkupDevice = { group: "Sprinkler", label: "Sprinkler head" };
export const HEAD_SUBJECT = "Sprinkler head";
/** The head symbol's real diameter (D: a fixed real size, so it scales with the drawing). */
export const HEAD_DIAMETER_MM = 300;
/** Founder 2026-12-30 (their sample): a red ring with a red dot in it, on white. */
export const HEAD_STYLE: MarkupStyle = { color: "#ff0000", width: 1, fontSize: 10, fill: "#ffffff" };

/** What is drawn in a head's ring: a dot, or a cross on exposed pipe. */
export function headSymbolOf(h: { head: HeadMeta }): HeadSymbol {
  return h.head.exposed ? EXPOSED_HEAD_SYMBOL : HEAD_SYMBOL;
}

/** How heads were drawn before: those stored so show as the new ones do. */
const FORMER_HEAD_COLOURS = { color: "#c62828", fill: "#ef9a9a" } as const;

/** The style a head is drawn in: its own, a head from before 2026-12-30 in the present colours. */
export function headLook(style: MarkupStyle): MarkupStyle {
  return style.color === FORMER_HEAD_COLOURS.color && style.fill === FORMER_HEAD_COLOURS.fill ? { ...style, color: HEAD_STYLE.color, fill: HEAD_STYLE.fill } : style;
}

/** A page's scale: mm per user space point along x and y (UserUnit applied). */
export type PageScale = { x: number; y: number };

export function pageScaleOf(calibration: Pick<Calibration, "xFactor" | "yFactor">, userUnit = 1): PageScale {
  const u = userUnit > 0 ? userUnit : 1;
  return { x: u * calibration.xFactor, y: u * calibration.yFactor };
}

export const toMm = (p: Point, s: PageScale): Point => ({ x: p.x * s.x, y: p.y * s.y });
export const toPage = (p: Point, s: PageScale): Point => ({ x: p.x / s.x, y: p.y / s.y });

export type HeadMarkup = Extract<Markup, { type: "ellipse" }> & { head: HeadMeta };

export function isHead(m: Markup): m is HeadMarkup {
  return m.type === "ellipse" && m.head !== undefined;
}

/** The head markups placed for `zoneId`. */
export function headsOfZone(markups: readonly Markup[], zoneId: string): HeadMarkup[] {
  return markups.filter((m): m is HeadMarkup => isHead(m) && m.head.zoneId === zoneId);
}

/** Before Story 10.13 a head did not carry its ruleset version; the only version there was then. */
export const FIRST_RULES: RuleSetRef = { id: "nzs4541", version: "1" };

/**
 * Story 10.13 (A7): the ruleset versions the engine placed these heads with, newest first.
 * Heads added or moved by hand are not the engine's and do not count.
 */
export function placedWith(heads: readonly HeadMarkup[]): RuleSetRef[] {
  const seen = new Map<string, RuleSetRef>();
  for (const h of heads) {
    if (h.head.kind !== "row" && h.head.kind !== "gapFill") continue;
    const ref = h.head.rules ?? FIRST_RULES;
    seen.set(`${ref.id}@${ref.version}`, ref);
  }
  return [...seen.values()].sort((a, b) => a.id.localeCompare(b.id) || Number(b.version) - Number(a.version));
}

/** A head's centre (page points). */
export function headCentre(h: HeadMarkup): Point {
  const [p0, , p2] = h.points;
  return { x: (p0.x + p2.x) / 2, y: (p0.y + p2.y) / 2 };
}

export type GuideMarkup = Extract<Markup, { type: "line" }> & { guide: true };

/** A head line: a line markup the designer drew for the engine (the 4541 panel's Add head line). */
export function isGuide(m: Markup): m is GuideMarkup {
  return m.type === "line" && m.guide === true;
}

/** A head line's look: a thin dashed green line, so it never reads as part of the drawing. */
export const GUIDE_STYLE: MarkupStyle = { color: "#1a8f3c", width: 0.75, fontSize: 10, dash: [6, 4] };
export const GUIDE_SUBJECT = "Head line";

/** The head lines of `zone`: those on its page whose middle lies in it. */
export function guidesOfZone(markups: readonly Markup[], zone: ZoneMarkup): GuideMarkup[] {
  return markups.filter((m): m is GuideMarkup => {
    if (!isGuide(m) || m.pageId !== zone.pageId) return false;
    const [a, b] = m.points;
    return pointInRegion({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, zone.points, zone.holes ?? []);
  });
}

/** Placement options stored on the zone (zone.options), as the engine takes them. */
export function zoneOptions(z: ZoneMarkup): Pick<EngineZone, "pattern" | "prefs"> {
  const o = z.zone.options ?? {};
  const num = (k: string) => (typeof o[k] === "number" && (o[k] as number) > 0 ? (o[k] as number) : undefined);
  const spacing = num("spacing");
  const wallDist = num("wallDist");
  return {
    ...(o.pattern === "staggered" ? { pattern: "staggered" as const } : {}),
    ...(spacing || wallDist ? { prefs: { ...(spacing ? { spacing } : {}), ...(wallDist ? { wallDist } : {}) } } : {}),
  };
}

/**
 * The engine's view of a zone: outline and holes in mm (each hole a column or a shaft by its tag),
 * the zone's options, and `locked` heads (kept where they are, e.g. moved by hand).
 */
export function engineZoneOf(
  z: ZoneMarkup,
  hazard: HazardClass,
  calibration: Pick<Calibration, "xFactor" | "yFactor">,
  userUnit = 1,
  locked: readonly HeadMarkup[] = [],
  guides: readonly GuideMarkup[] = [],
): EngineZone {
  const s = pageScaleOf(calibration, userUnit);
  const ring = (r: readonly Point[]) => r.map((p) => toMm(p, s));
  return {
    zoneId: z.id,
    hazard,
    barriers: [
      { kind: "wall", ring: ring(z.points) },
      ...(z.holes ?? []).map((h, i) => ({ kind: holeTagOf(z, i, calibration, userUnit), ring: ring(h) })),
    ],
    ...zoneOptions(z),
    ...(locked.length ? { locked: locked.map((h) => ({ id: h.id, ...toMm(headCentre(h), s) })) } : {}),
    ...(guides.length ? { guides: guides.map((g) => ({ a: toMm(g.points[0], s), b: toMm(g.points[1], s) })) } : {}),
  };
}

/**
 * The head markup for an engine head (mm): a circle HEAD_DIAMETER_MM across, a device counted as
 * a sprinkler head, linked to its zone. A locked head keeps its markup (the caller reuses it).
 */
export function headMarkup(
  head: Pick<PlacedHead, "x" | "y"> & { kind: HeadMeta["kind"] },
  zone: Pick<ZoneMarkup, "id" | "pageId">,
  scale: PageScale,
  id: string,
  createdAt: string,
  rules?: RuleSetRef,
): HeadMarkup {
  return headSymbol(head, zone.pageId, { zoneId: zone.id, kind: head.kind, ...(rules ? { rules: { id: rules.id, version: rules.version } } : {}) }, scale, id, createdAt);
}

/** What a head is besides where it is: on exposed pipe, or joined to its pipe by hand. */
export type HeadOf = Pick<HeadMeta, "exposed" | "flexi">;
const headOf = ({ exposed, flexi }: HeadMeta): HeadOf => ({ ...(exposed ? { exposed } : {}), ...(flexi ? { flexi } : {}) });

/**
 * A head the designer puts at `at` (mm) by hand (founder 2026-12-22: no zone needed). It carries the
 * hazard class it was placed for, so its coverage shows with or without a zone round it.
 */
export function manualHead(at: Point, pageId: string, zoneId: string | null, hazard: HazardClass, scale: PageScale, id: string, createdAt: string, of: HeadOf = {}): HeadMarkup {
  return headSymbol(at, pageId, { ...(zoneId ? { zoneId } : {}), kind: "manual", hazard, ...of }, scale, id, createdAt);
}

export type FreeHead = HeadMarkup & { head: HeadMeta & { hazard: HazardClass } };

/** The heads of `markups` no zone there holds (never in one, or theirs was deleted) that know their hazard class. */
export function freeHeads(markups: readonly Markup[]): FreeHead[] {
  const zones = new Set(markups.filter(isZone).map((z) => z.id));
  return markups.filter((m): m is FreeHead => isHead(m) && m.head.hazard !== undefined && !(m.head.zoneId && zones.has(m.head.zoneId)));
}

function headSymbol(at: Point, pageId: string, meta: HeadMeta, scale: PageScale, id: string, createdAt: string): HeadMarkup {
  const c = toPage(at, scale);
  const rx = HEAD_DIAMETER_MM / 2 / scale.x;
  const ry = HEAD_DIAMETER_MM / 2 / scale.y;
  return {
    id,
    pageId,
    createdAt,
    type: "ellipse",
    style: HEAD_STYLE,
    subject: HEAD_SUBJECT,
    device: HEAD_DEVICE,
    head: meta,
    points: [
      { x: c.x - rx, y: c.y - ry },
      { x: c.x + rx, y: c.y - ry },
      { x: c.x + rx, y: c.y + ry },
      { x: c.x - rx, y: c.y + ry },
    ],
  };
}

/** Story 9.10: the zone whose area (holes excluded) holds `p` (page points), the topmost when they overlap. */
export function zoneAt(p: Point, zones: readonly ZoneMarkup[]): ZoneMarkup | null {
  for (let i = zones.length - 1; i >= 0; i--) if (pointInRegion(p, zones[i].points, zones[i].holes ?? [])) return zones[i];
  return null;
}

/**
 * Story 9.10 (FR76, D2): a head the designer edits stops being the engine's. A head moved, resized
 * or rotated (its points changed), or a head copied or pasted (a new head that is not a restore),
 * becomes `manual` (a `locked` head stays locked), and it joins the zone its centre now sits in
 * (when it sits in none, a head with a hazard class of its own leaves its zone; any other keeps it). Re-running placement keeps manual heads where they are.
 * A zone drawn or reshaped round heads that are in no zone takes them in, in the same step, so an
 * outline drawn after the heads checks them (founder 2026-12-22).
 * Everything else in `op` is returned as it is. `markups`: the document's markups (for the zones).
 */
export function refineHeadEdits(op: DocOp, markups: readonly Markup[]): DocOp {
  if (op.kind === "compound") {
    const ops = op.ops.map((o) => refineSimple(o, markups));
    return ops.every((o, i) => o === op.ops[i]) ? op : { ...op, ops };
  }
  const refined = refineSimple(op, markups);
  const joining = headsTakenIn(refined, markups);
  return joining ? { kind: "compound", documentId: op.documentId, ops: [refined, joining] } : refined;
}

/** The update that puts the free heads inside `op`'s new or reshaped zones into them; null: none. */
function headsTakenIn(op: SimpleDocOp, markups: readonly Markup[]): SimpleDocOp | null {
  if (op.kind !== "markups.update" && (op.kind !== "markups.add" || op.at)) return null;
  const was = new Map(op.kind === "markups.update" ? op.before.map((m) => [m.id, m]) : []);
  const own = op.kind === "markups.update" ? op.after : op.markups;
  const zones = zonesByPage(
    own.filter((m) => {
      const b = was.get(m.id);
      return isZone(m) && !(b && isZone(b) && samePoints(b.points, m.points) && b.holes === m.holes);
    }),
  );
  if (zones.size === 0) return null;
  const ids = new Set(own.map((m) => m.id));
  const before: HeadMarkup[] = [];
  const after: HeadMarkup[] = [];
  for (const h of freeHeads(markups)) {
    const zone = ids.has(h.id) ? null : zoneAt(headCentre(h), zones.get(h.pageId) ?? []);
    if (!zone) continue;
    before.push(h);
    after.push({ ...h, head: { ...h.head, zoneId: zone.id } });
  }
  return before.length > 0 ? { kind: "markups.update", documentId: op.documentId, before, after } : null;
}

function refineSimple(op: SimpleDocOp, markups: readonly Markup[]): SimpleDocOp {
  if (op.kind === "markups.update") {
    if (!op.after.some(isHead)) return op;
    const before = new Map(op.before.map((m) => [m.id, m]));
    const zones = zonesByPage(markups);
    const after = op.after.map((m) => {
      const was = before.get(m.id);
      return isHead(m) && (!was || !samePoints(was.points, m.points)) ? edited(m, zones) : m;
    });
    return after.every((m, i) => m === op.after[i]) ? op : { ...op, after };
  }
  // A restore (an undo of a delete) carries its positions: those heads are put back as they were.
  if (op.kind === "markups.add" && !op.at) {
    if (!op.markups.some(isHead)) return op;
    // A zone pasted with its heads: they join the new zone (it is on top of any it covers).
    const zones = zonesByPage([...markups, ...op.markups]);
    const added = op.markups.map((m) => (isHead(m) ? edited(m, zones) : m));
    return added.every((m, i) => m === op.markups[i]) ? op : { ...op, markups: added };
  }
  return op;
}

function zonesByPage(markups: readonly Markup[]): Map<string, ZoneMarkup[]> {
  const out = new Map<string, ZoneMarkup[]>();
  for (const m of markups) {
    if (!isZone(m)) continue;
    const list = out.get(m.pageId);
    if (list) list.push(m);
    else out.set(m.pageId, [m]);
  }
  return out;
}

function edited(h: HeadMarkup, zones: ReadonlyMap<string, readonly ZoneMarkup[]>): HeadMarkup {
  const kind = h.head.kind === "locked" ? "locked" : "manual";
  const { hazard } = h.head;
  const zoneId = zoneAt(headCentre(h), zones.get(h.pageId) ?? [])?.id ?? (hazard ? undefined : h.head.zoneId);
  return kind === h.head.kind && zoneId === h.head.zoneId ? h : { ...h, head: { ...(zoneId ? { zoneId } : {}), kind, ...(hazard ? { hazard } : {}), ...headOf(h.head) } };
}

function samePoints(a: readonly Point[], b: readonly Point[]): boolean {
  return a.length === b.length && a.every((p, i) => p.x === b[i].x && p.y === b[i].y);
}
