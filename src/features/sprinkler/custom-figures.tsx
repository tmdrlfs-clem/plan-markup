"use client";

// Founder 2026-12-30: the hazard class Custom, whose spacing figures the designer types in. It starts
// at EHH's 3 m × 3 m; each change makes the class of the selected heads and rooms, and of those to come.

import { useState } from "react";

import { NumberField } from "@/components/ui/number-field";
import { FIGURES, customHazard, customRule, withSpacing, type CustomFigures as Figures, type CustomHazard } from "@/core/sprinkler/rules/hazard";

export const CUSTOM_NOTE = "To wall and area follow the spacing until you set them.";
/** The field goes back to the figure it had, so the message names the one not taken. */
export const OVER_MIN = (typed: number, min: number) => `${typed} m is not above the min spacing, ${min} m`;
export const UNDER_MAX = (typed: number, max: number) => `${typed} m is not below the max spacing, ${max} m`;

export function CustomFigures({ hazard, onChange }: { hazard: CustomHazard; onChange: (hazard: CustomHazard) => void }) {
  const [problem, setProblem] = useState<{ at: keyof Figures; text: string; of: CustomHazard } | null>(null);
  const figures = customRule(hazard);
  if (!figures) return null;
  const set = (at: keyof Figures, next: Figures) => {
    const made = customHazard(next);
    // Out of the fields' limits is held back by the fields; left is a min spacing not below the max.
    setProblem(made ? null : { at, text: at === "Smin" ? UNDER_MAX(next.Smin, figures.Smax) : OVER_MIN(next.Smax, figures.Smin), of: hazard });
    if (made && made !== hazard) onChange(made);
  };
  const metres = (at: "Smax" | "Wmax" | "Smin", min: number, to: (m: number) => Figures) => (
    <NumberField
      kind="length"
      unit="m"
      label={FIGURES[at].label}
      value={figures[at] * 1000}
      min={min}
      max={FIGURES[at].max}
      step={0.1}
      error={problem?.at === at && problem.of === hazard ? problem.text : undefined}
      onValueChange={(mm) => set(at, to(mm / 1000))}
    />
  );
  return (
    // Typing again takes the message away; the figure typed is checked as it is entered.
    <div className="flex flex-col gap-1" role="group" aria-label="Custom spacing" data-testid="custom-figures" onChange={() => setProblem(null)}>
      {metres("Smax", 0.5, (m) => withSpacing(figures, m))}
      {metres("Wmax", 0.1, (m) => ({ ...figures, Wmax: m }))}
      <NumberField label="Max area" suffix="m²" value={figures.Amax} min={0.5} max={FIGURES.Amax.max} step={0.5} onValueChange={(m2) => set("Amax", { ...figures, Amax: m2 })} />
      {metres("Smin", 0.1, (m) => ({ ...figures, Smin: m }))}
    </div>
  );
}
