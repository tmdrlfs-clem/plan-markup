// Icons lucide does not have, drawn in its style (24 × 24, 2 px round strokes).

import { createLucideIcon } from "lucide-react";

/** The Arc markup: a quarter arc with its end points. */
export const ArcIcon = createLucideIcon("arc", [
  ["path", { d: "M4 20A16 16 0 0 1 20 4", key: "arc" }],
  ["circle", { cx: "4", cy: "20", r: "1.5", key: "a" }],
  ["circle", { cx: "20", cy: "4", r: "1.5", key: "b" }],
]);

/** Text highlight: a T over a highlighter bar. */
export const TextHighlightIcon = createLucideIcon("text-highlight", [
  ["path", { d: "M6 4h12", key: "top" }],
  ["path", { d: "M12 4v11", key: "stem" }],
  ["rect", { x: "3", y: "17", width: "18", height: "4", rx: "1", key: "bar" }],
]);

/** Squiggly underline: a T over a wave. */
export const SquigglyIcon = createLucideIcon("squiggly", [
  ["path", { d: "M6 3h12", key: "top" }],
  ["path", { d: "M12 3v12", key: "stem" }],
  ["path", { d: "M3 20l3-2 3 2 3-2 3 2 3-2 3 2", key: "wave" }],
]);

/** Insert text: a caret under a text line. */
export const InsertTextIcon = createLucideIcon("insert-text", [
  ["path", { d: "M4 6h16", key: "line" }],
  ["path", { d: "M7 20l5-9 5 9", key: "caret" }],
]);

/** Replace text: struck text with a caret above. */
export const ReplaceTextIcon = createLucideIcon("replace-text", [
  ["path", { d: "M3 16h18", key: "strike" }],
  ["path", { d: "M6 12v8M18 12v8", key: "ends" }],
  ["path", { d: "M8 9l4-6 4 6", key: "caret" }],
]);

/** Text box with a cloud border: a box with a wavy bottom edge and text lines. */
export const TextCloudIcon = createLucideIcon("text-cloud", [
  ["path", { d: "M4 16V4h16v12", key: "box" }],
  ["path", { d: "M4 16c1.3 2 2.7 2 4 0s2.7-2 4 0 2.7 2 4 0 2.7-2 4 0", key: "wave" }],
  ["path", { d: "M8 8h8M8 12h5", key: "lines" }],
]);

/** A pendent sprinkler head from the side: fitting, frame arms, bulb and deflector (founder 2026-12-23; the ring and dot tried on 2026-12-30 went back to it). */
export const SprinklerHeadIcon = createLucideIcon("sprinkler-head", [
  ["path", { d: "M9 5V2h6v3", key: "fitting" }],
  ["path", { d: "M12 17.5C7 15 4.5 10.5 7 5h10c2.5 5.5 0 10-5 12.5", key: "frame" }],
  ["path", { d: "M12 9v4", key: "bulb" }],
  ["path", { d: "M4 21v-2.5h16V21", key: "deflector" }],
]);

/** Flatten: an arrow pressing the markups down onto the sheet (founder 2026-12-30). */
export const FlattenIcon = createLucideIcon("flatten", [
  ["path", { d: "M12 2v9", key: "stem" }],
  ["path", { d: "m8 7.5 4 4 4-4", key: "head" }],
  ["path", { d: "M6.5 13 3 15.5l9 5.5 9-5.5-3.5-2.5", key: "sheet" }],
]);

/** Unflatten: an arrow lifting them off it. */
export const UnflattenIcon = createLucideIcon("unflatten", [
  ["path", { d: "M12 11.5v-9", key: "stem" }],
  ["path", { d: "m8 6 4-4 4 4", key: "head" }],
  ["path", { d: "M6.5 13 3 15.5l9 5.5 9-5.5-3.5-2.5", key: "sheet" }],
]);

/** Remove colour: a painter's palette struck through. */
export const RemoveColourIcon = createLucideIcon("remove-colour", [
  ["path", { d: "M7 4.3A9.5 9.5 0 0 1 21.5 12c0 2.4-1.7 3.5-3.6 3.5", key: "right" }],
  ["path", { d: "M4.3 6.6A9.5 9.5 0 0 0 12 21.5c1.4 0 2-.9 2-1.8 0-1-.7-1.4-.7-2.4 0-.6.2-1 .5-1.3", key: "left" }],
  ["circle", { cx: "12.5", cy: "6.8", r: "0.8", key: "a" }],
  ["circle", { cx: "17", cy: "10", r: "0.8", key: "b" }],
  ["circle", { cx: "7", cy: "12", r: "0.8", key: "c" }],
  ["path", { d: "M2.5 2.5l19 19", key: "strike" }],
]);
