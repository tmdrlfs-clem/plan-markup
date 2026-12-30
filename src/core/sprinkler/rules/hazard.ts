/**
 * The hazard classes a head and a room are laid out by (founder 2026-12-30): ELH, OH, and Custom,
 * whose spacing figures the designer types in. A Custom class is written with its figures
 * ("Custom 3/1.5/9/1.8": max spacing, max to wall, max area per head, min spacing), so a head keeps
 * the ones it was placed by, and two are of one class only when their figures agree.
 *
 * On its own, with no figures read in: the markup schema uses it, also outside the app (scripts/).
 */
import { z } from "zod";

/** The classes with figures of their own in a ruleset. */
export const HAZARDS = ["ELH", "OH"] as const;
export type Hazard = (typeof HAZARDS)[number];

/** OH was three classes, with the same figures; drawings, mappings and the database still name them. */
const FORMER_OH = ["OH1", "OH2", "OH3"] as const;
const presentName = (v: unknown): unknown => (FORMER_OH.some((h) => h === v) ? "OH" : v);

/** A ruleset's or a mapping's class, as stored: OH1 to OH3 read as OH. */
export const hazardSchema = z.preprocess(presentName, z.enum(HAZARDS, { error: "Choose a hazard class." }));

export const FIGURE_KEYS = ["Amax", "Smax", "Smin", "Wmax", "Wmin"] as const;
export type FigureKey = (typeof FIGURE_KEYS)[number];

/** What each figure is, its unit and the largest value the database takes. */
export const FIGURES: Record<FigureKey, { label: string; unit: "m" | "m²"; max: number }> = {
  Amax: { label: "Max area per head", unit: "m²", max: 100 },
  Smax: { label: "Max spacing", unit: "m", max: 50 },
  Smin: { label: "Min spacing", unit: "m", max: 50 },
  Wmax: { label: "Max to wall", unit: "m", max: 50 },
  Wmin: { label: "Min to wall", unit: "m", max: 50 },
};

const metres = z.number().finite().positive();

export const hazardRuleSchema = z
  .strictObject({ Amax: metres, Smax: metres, Smin: metres, Wmax: metres, Wmin: metres })
  .refine((r) => r.Smin < r.Smax, { message: "Smin must be below Smax", path: ["Smin"] })
  .refine((r) => r.Wmin < r.Wmax, { message: "Wmin must be below Wmax", path: ["Wmin"] });
export type HazardRule = z.infer<typeof hazardRuleSchema>;

export const CUSTOM = "Custom";
export type CustomHazard = `${typeof CUSTOM} ${number}/${number}/${number}/${number}`;
export type HazardClass = Hazard | CustomHazard;
/** The figures of a Custom class the designer sets. */
export type CustomFigures = Pick<HazardRule, "Smax" | "Wmax" | "Amax" | "Smin">;

/** The least distance to a wall, the same for every class (NZS 4541 v1), so a Custom class does not ask for it. */
const CUSTOM_WMIN = 0.05;
/** Founder 2026-12-30: Custom starts at EHH's 3 m × 3 m (half of it to a wall, 9 m² per head; the min spacing of the other classes). */
export const CUSTOM_START: CustomFigures = { Smax: 3, Wmax: 1.5, Amax: 9, Smin: 1.8 };

const CUSTOM_PATTERN = /^Custom (\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/;
/** To the millimetre. */
const mm = (v: number): number => Number(v.toFixed(3));

/** The Custom class with `f`; null: figures that cannot be (over their limit, or the min spacing not below the max). */
export function customHazard(f: CustomFigures): CustomHazard | null {
  const hazard: CustomHazard = `${CUSTOM} ${mm(f.Smax)}/${mm(f.Wmax)}/${mm(f.Amax)}/${mm(f.Smin)}`;
  return customRule(hazard) ? hazard : null;
}

const read = new Map<string, HazardRule | null>();

/** The figures a Custom class holds; null: it is not one. The same object each time, so what is worked out by it can be kept. */
export function customRule(hazard: string): HazardRule | null {
  const known = read.get(hazard);
  if (known !== undefined) return known;
  const match = CUSTOM_PATTERN.exec(hazard);
  if (!match) return null;
  const [Smax, Wmax, Amax, Smin] = match.slice(1).map(Number);
  const parsed = hazardRuleSchema.safeParse({ Amax, Smax, Smin, Wmax, Wmin: CUSTOM_WMIN });
  const rule = parsed.success && FIGURE_KEYS.every((k) => parsed.data[k] <= FIGURES[k].max) ? parsed.data : null;
  read.set(hazard, rule);
  return rule;
}

export function isCustom(hazard: string): hazard is CustomHazard {
  return customRule(hazard) !== null;
}

/** `value` as a class (a former OH1 to OH3 as OH); null: it is none. */
export function hazardClassOf(value: unknown): HazardClass | null {
  const v = presentName(value);
  if (typeof v !== "string") return null;
  return HAZARDS.find((h) => h === v) ?? (isCustom(v) ? v : null);
}

/** The class a head or a room holds. */
export const hazardClassSchema = z.preprocess(
  (v) => hazardClassOf(v) ?? v,
  z.custom<HazardClass>((v) => hazardClassOf(v) !== null, "Not a hazard class."),
);

/** The class as named to the designer: "Custom" without its figures. */
export function hazardName(hazard: HazardClass): string {
  return isCustom(hazard) ? CUSTOM : hazard;
}

/**
 * `f` with another max spacing. The distance to a wall (half of it) and the area per head (its
 * square) go with it as long as they are what the old spacing gave; one set by hand stays.
 */
export function withSpacing(f: CustomFigures, Smax: number): CustomFigures {
  const same = (a: number, b: number) => Math.abs(a - b) < 0.0015;
  return {
    ...f,
    Smax,
    Wmax: same(f.Wmax, f.Smax / 2) ? mm(Smax / 2) : f.Wmax,
    Amax: same(f.Amax, f.Smax * f.Smax) ? mm(Math.min(Smax * Smax, FIGURES.Amax.max)) : f.Amax,
  };
}
