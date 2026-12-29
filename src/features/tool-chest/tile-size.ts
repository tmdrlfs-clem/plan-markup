// How large the Tool Chest shows its tools (founder 2026-12-30, as Revu's slider under its
// tool sets): kept per browser. Small pictures stand alone, as many to a row as fit; from
// NAMED_FROM up each tool has its name under it.

import { createStore } from "zustand/vanilla";

export const TILE_SIZE = { min: 24, max: 96, step: 4, initial: 48 } as const;
/** The smallest picture (px) with the tool's name under it. */
export const NAMED_FROM = 48;
export const TILE_SIZE_KEY = "pm.tool-chest-size.v1";

/** `px` as a size the slider has. */
export function clampTileSize(px: number): number {
  if (!Number.isFinite(px)) return TILE_SIZE.initial;
  const stepped = Math.round(px / TILE_SIZE.step) * TILE_SIZE.step;
  return Math.min(TILE_SIZE.max, Math.max(TILE_SIZE.min, stepped));
}

/** The size last chosen in this browser. */
export function rememberedTileSize(): number {
  try {
    const raw = window.localStorage.getItem(TILE_SIZE_KEY);
    return raw === null || raw.trim() === "" ? TILE_SIZE.initial : clampTileSize(Number(raw));
  } catch {
    return TILE_SIZE.initial; // on the server, or storage blocked
  }
}

export const tileSizeStore = createStore<{ px: number }>(() => ({ px: rememberedTileSize() }));

export function setTileSize(px: number): void {
  const next = clampTileSize(px);
  if (next === tileSizeStore.getState().px) return;
  tileSizeStore.setState({ px: next });
  try {
    window.localStorage.setItem(TILE_SIZE_KEY, String(next));
  } catch {
    // Storage full or blocked: the size is simply not remembered.
  }
}

/** The narrowest column (px) a picture of `px` stands in: its name's room, or just its margin. */
export function tileColumn(px: number): number {
  return px >= NAMED_FROM ? Math.max(72, px + 16) : px + 8;
}
