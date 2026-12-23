// A page's scale (mm per page point) by its page id, from the viewer's calibrations.
import type { Calibration } from "@/core/calibration/calibration";
import { pageScaleOf, type PageScale } from "@/core/sprinkler/heads";
import { viewerStore } from "@/features/viewer";

/** The page's size as the viewer shows it (points); null: not open. */
export function pageInfoOf(pageId: string) {
  return viewerStore.getState().pages[Number(pageId.slice(pageId.lastIndexOf(":") + 1))] ?? null;
}

export type PageCalibration = { calibration: Calibration | null; userUnit: number };

/** The page's calibration and UserUnit. */
export function calibrationOfPage(pageId: string): PageCalibration {
  const u = pageInfoOf(pageId)?.userUnit;
  return { calibration: viewerStore.getState().calibrations[pageId] ?? null, userUnit: u && u > 0 ? u : 1 };
}

/** The page's scale; null: not calibrated. */
export function scaleOfPage(pageId: string): PageScale | null {
  const { calibration } = calibrationOfPage(pageId);
  if (!calibration) return null;
  return pageScaleOf(calibration, pageInfoOf(pageId)?.userUnit ?? 1);
}
