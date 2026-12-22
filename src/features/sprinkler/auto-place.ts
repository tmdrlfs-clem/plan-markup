/**
 * Founder 2026-12-22: the designer lays the heads out, and the panel helps draw and check them. Auto
 * place heads (with its head lines and checklist) is set aside, not removed: it shows again in a
 * browser whose localStorage has `pm.auto-place.v1` = "1".
 */
export const AUTO_PLACE_KEY = "pm.auto-place.v1";

export function autoPlaceShown(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(AUTO_PLACE_KEY) === "1";
  } catch {
    return false;
  }
}
