import { describe, expect, it } from "vitest";

import { CUSTOM_START, customHazard, customRule, hazardClassOf, hazardClassSchema, hazardName, isCustom, withSpacing } from "./hazard";
import { NZS4541_V1, ruleFor } from "./rules";

describe("the hazard classes (founder 2026-12-30: ELH, OH and Custom)", () => {
  it("reads the former OH1 to OH3 as OH, and nothing unknown", () => {
    expect(["ELH", "OH", "OH1", "OH2", "OH3"].map(hazardClassOf)).toEqual(["ELH", "OH", "OH", "OH", "OH"]);
    for (const bad of ["OH4", "EHH", "", null, undefined, 3, "Custom", "Custom 3/1.5/9"]) expect(hazardClassOf(bad)).toBeNull();
    expect(hazardClassSchema.parse("OH2")).toBe("OH");
    expect(hazardClassSchema.optional().parse(undefined)).toBeUndefined();
    expect(hazardClassSchema.safeParse("HH").success).toBe(false);
  });

  it("Custom starts at EHH's 3 m × 3 m and carries its figures", () => {
    const start = customHazard(CUSTOM_START)!;
    expect(start).toBe("Custom 3/1.5/9/1.8");
    expect(customRule(start)).toEqual({ Smax: 3, Wmax: 1.5, Amax: 9, Smin: 1.8, Wmin: 0.05 });
    // The same object each time: what is worked out by it is kept.
    expect(customRule(start)).toBe(customRule(start));
    expect(hazardName(start)).toBe("Custom");
    expect(hazardName("OH")).toBe("OH");
    expect(ruleFor(NZS4541_V1, start).Smax).toBe(3);
    expect(ruleFor(NZS4541_V1, "ELH")).toBe(NZS4541_V1.hazards.ELH);
    expect(isCustom("ELH")).toBe(false);
    expect(customHazard({ Smax: 3.2004, Wmax: 1.6, Amax: 10.24, Smin: 1.8 })).toBe("Custom 3.2/1.6/10.24/1.8");
  });

  it("refuses figures that cannot be: the min spacing not below the max, none, or over the limit", () => {
    for (const bad of [{ Smin: 3 }, { Smax: 1.8 }, { Wmax: 0.05 }, { Amax: 0 }, { Smax: 51 }, { Amax: 101 }, { Smax: Number.NaN }, { Smax: -3 }]) expect(customHazard({ ...CUSTOM_START, ...bad })).toBeNull();
  });

  it("the wall distance and the area go with the spacing until they are set by hand", () => {
    expect(withSpacing(CUSTOM_START, 3.5)).toEqual({ Smax: 3.5, Wmax: 1.75, Amax: 12.25, Smin: 1.8 });
    expect(withSpacing(withSpacing(CUSTOM_START, 3.333), 4)).toEqual({ Smax: 4, Wmax: 2, Amax: 16, Smin: 1.8 });
    expect(withSpacing({ ...CUSTOM_START, Amax: 12 }, 4)).toEqual({ Smax: 4, Wmax: 2, Amax: 12, Smin: 1.8 });
    expect(withSpacing({ ...CUSTOM_START, Wmax: 1.2 }, 4)).toMatchObject({ Wmax: 1.2, Amax: 16 });
    expect(withSpacing(CUSTOM_START, 12).Amax).toBe(100);
  });
});
