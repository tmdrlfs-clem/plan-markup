// Story 7.3 (FR41, UX-DR19): the Tool Chest tool armed for placing (the
// viewer's Stamp tool places it at each click until Esc; S arms the last one
// again), and the tile being dragged onto the canvas (placed once). Nothing
// here imports the editor or the viewer.

import { createStore } from "zustand/vanilla";

import type { PlacedTool } from "@/core/tools/place";

export type StampTool = PlacedTool & { id: string; name: string };

/** Story 9.10: `heads`: the Stamp tool adds sprinkler heads (the 4541 panel's Add head), not the armed tool. */
/** Founder 2026-12-23: `dimensions`: a click switches the site dimension there on or off (the Sprinkler panel's Choose). */
export const stampStore = createStore<{ armed: StampTool | null; dragging: StampTool | null; heads: boolean; dimensions?: boolean }>(() => ({ armed: null, dragging: null, heads: false }));

/** The type a tile's drag carries (the drop reads the tool from `dragging`). */
export const TOOL_DRAG_TYPE = "application/x-plan-markup-tool";

export function setArmedStamp(tool: StampTool | null): void {
  stampStore.setState({ armed: tool, heads: false, dimensions: false });
}

export function setDraggedStamp(tool: StampTool | null): void {
  stampStore.setState({ dragging: tool });
}

/** Another user's workspace: nothing armed. */
export function resetStamps(): void {
  stampStore.setState({ armed: null, dragging: null, heads: false, dimensions: false });
}

/** Story 9.10: the Stamp tool adds heads (on) or places the armed tool (off). */
export function setStampHeads(heads: boolean): void {
  if (stampStore.getState().heads !== heads) stampStore.setState(heads ? { heads, dimensions: false } : { heads });
}

/** Founder 2026-12-23: the Stamp tool switches site dimensions on and off (on) or not. */
export function setStampDimensions(dimensions: boolean): void {
  if ((stampStore.getState().dimensions ?? false) !== dimensions) stampStore.setState(dimensions ? { dimensions, heads: false } : { dimensions });
}
