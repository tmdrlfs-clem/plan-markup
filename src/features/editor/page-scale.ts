// A page's scale (mm per page point) by its page id, from the viewer's calibrations.
import { pageScaleOf, type PageScale } from "@/core/sprinkler/heads";
import { viewerStore } from "@/features/viewer";

/** The page's scale; null: not calibrated. */
export function scaleOfPage(pageId: string): PageScale | null {
  const { calibrations, pages } = viewerStore.getState();
  const calibration = calibrations[pageId];
  if (!calibration) return null;
  return pageScaleOf(calibration, pages[Number(pageId.slice(pageId.lastIndexOf(":") + 1))]?.userUnit ?? 1);
}
