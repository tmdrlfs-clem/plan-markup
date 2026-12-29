/**
 * The four ways to design sprinklers (founder 2026-12-30): the Sprinkler button lists them first, and
 * the one chosen says which tools its panel shows and what the Head and Pipe tools make. The founder
 * adds to each way later, so what differs between them is asked here and nowhere else.
 */
import { createStore } from "zustand/vanilla";

import type { HeadOf } from "@/core/sprinkler/heads";

/**
 * `heads`: heads alone. `flexi`: a pipe, and heads joined to it one by one, each by its own flexi.
 * `exposed`: heads right on the pipe. `auto`: heads first; a pipe drawn beside them joins them all.
 */
export const SPRINKLER_WAYS = ["heads", "flexi", "exposed", "auto"] as const;
export type SprinklerWay = (typeof SPRINKLER_WAYS)[number];

/** `way`: the one last chosen (null: none yet). `open`: its tools are shown, not the list of the four. */
export const sprinklerWayStore = createStore<{ way: SprinklerWay | null; open: boolean }>(() => ({ way: null, open: false }));

export function setSprinklerWay(way: SprinklerWay): void {
  sprinklerWayStore.setState({ way, open: true });
}

/** Back to the list of the four; the tool in use stays in hand. */
export function listSprinklerWays(): void {
  if (sprinklerWayStore.getState().open) sprinklerWayStore.setState({ open: false });
}

/** What a head made now is, besides where it is: a cross on exposed pipe, or joined to its pipe by hand. */
export function headOfWay(way = sprinklerWayStore.getState().way): HeadOf {
  if (way === "exposed") return { exposed: true };
  return way === "flexi" ? { flexi: true } : {};
}
