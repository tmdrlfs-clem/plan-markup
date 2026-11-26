// Select Area, on screen (core/markup/clip-tiles.ts): the detail of a pasted
// part zoomed in past its picture, drawn from its own PDF. Each part's PDF is
// opened in a render worker of its own (a few at most, the least recently
// drawn closed first); its tiles are kept within a memory budget. A tile not
// drawn yet leaves the picture showing there; the layer is painted again when
// it comes. Tiles a frame no longer wants are cancelled after it.

import { clipBytes } from "@/core/markup/clip";
import { clipTilePlan, clipTileTransform, CLIP_TILE_SIZE } from "@/core/markup/clip-tiles";
import { LruByteCache } from "@/core/render/tiles";
import { notifyMarkups } from "@/features/viewer";
import { RenderClient } from "@/workers/rpc";

type Point = { x: number; y: number };

/** At most this many parts' PDFs open at once. */
export const MAX_CLIP_WORKERS = 3;
/** Detail tiles kept in memory (bytes). */
export const CLIP_TILE_BUDGET = 128 * 1024 * 1024;

type Slot = {
  id: number;
  client: RenderClient | null;
  /** The clip page's size as shown (pt); null while opening or when it failed. */
  shown: { width: number; height: number } | null;
  failed: boolean;
  pending: Map<string, number>;
  wanted: Set<string>;
};

let nextSlot = 1;
const slots = new Map<string, Slot>();
const tiles = new LruByteCache<ImageBitmap>(CLIP_TILE_BUDGET, (_k, b) => b.close?.());
let sweepQueued = false;

function createClient(): RenderClient {
  return new RenderClient(() => new Worker(new URL("../../workers/render.worker.ts", import.meta.url), { type: "module" }), { attachErrorReporting: false });
}

function close(pdf: string, slot: Slot): void {
  slot.client?.terminate();
  slots.delete(pdf);
  const prefix = `${slot.id}|`;
  for (const key of [...tilesKeys()]) if (key.startsWith(prefix)) tiles.take(key)?.close?.();
}

const tileKeys = new Set<string>();
function tilesKeys(): Iterable<string> {
  for (const k of tileKeys) if (!tiles.has(k)) tileKeys.delete(k);
  return tileKeys;
}

/** The slot of `pdf` (opened on first use; the least recently used closed past the limit). */
function slotOf(pdf: string): Slot | null {
  const known = slots.get(pdf);
  if (known) {
    // Most recently drawn last.
    slots.delete(pdf);
    slots.set(pdf, known);
    return known;
  }
  if (typeof Worker === "undefined") return null;
  const bytes = clipBytes(pdf);
  if (!bytes) return null;
  while (slots.size >= MAX_CLIP_WORKERS) {
    const [oldest, slot] = slots.entries().next().value!;
    close(oldest, slot);
  }
  const slot: Slot = { id: nextSlot++, client: createClient(), shown: null, failed: false, pending: new Map(), wanted: new Set() };
  slots.set(pdf, slot);
  const buffer = bytes.buffer as ArrayBuffer;
  slot.client!.request("render.open", { bytes: buffer }, { transfer: [buffer] }).promise.then(
    (opened) => {
      const page = opened.pages[0];
      if (!page || slots.get(pdf) !== slot) return;
      slot.shown = { width: page.width, height: page.height };
      notifyMarkups({});
    },
    () => {
      slot.failed = true;
      slot.client?.terminate();
      slot.client = null;
    },
  );
  return slot;
}

function sweep(): void {
  sweepQueued = false;
  for (const slot of slots.values()) {
    const stale = [...slot.pending].filter(([key]) => !slot.wanted.has(key));
    if (stale.length > 0 && slot.client) slot.client.cancel(stale.map(([, reqId]) => reqId));
    for (const [key] of stale) slot.pending.delete(key);
    slot.wanted.clear();
  }
}

/**
 * Draws the detail of the clip `pdf` (its picture `previewWidth` px wide, already drawn)
 * onto device corners p0 top left, p1 top right, p3 bottom left on a canvas of `canvas`
 * device px, as far as its tiles are ready; asks for the others.
 */
export function paintClipDetail(
  c: CanvasRenderingContext2D,
  pdf: string,
  previewWidth: number,
  corners: readonly [Point, Point, Point, Point],
  canvas: { width: number; height: number },
): void {
  const slot = slotOf(pdf);
  if (!slot || slot.failed || !slot.shown || !slot.client) return;
  const shown = slot.shown;
  const plan = clipTilePlan(shown, previewWidth, corners, canvas);
  if (!plan) return;
  c.save();
  c.transform(...clipTileTransform(plan, shown, corners));
  for (const { col, row } of plan.tiles) {
    const key = `${slot.id}|${plan.bucket}|${col}|${row}`;
    const bitmap = tiles.get(key);
    if (bitmap) {
      const x = col * CLIP_TILE_SIZE;
      const y = row * CLIP_TILE_SIZE;
      c.drawImage(bitmap, x, y, bitmap.width, bitmap.height);
      continue;
    }
    slot.wanted.add(key);
    if (slot.pending.has(key)) continue;
    const call = slot.client.request("render.tile", { page: 1, bucket: plan.bucket, scale: plan.scale, col, row, tileSize: CLIP_TILE_SIZE });
    slot.pending.set(key, call.reqId);
    call.promise.then(
      ({ tile }) => {
        slot.pending.delete(key);
        if (!slots.has(pdf) || slots.get(pdf) !== slot) return void tile.bitmap.close?.();
        tiles.set(key, tile.bitmap, tile.bitmap.width * tile.bitmap.height * 4);
        tileKeys.add(key);
        notifyMarkups({});
      },
      () => {
        slot.pending.delete(key);
      },
    );
  }
  c.restore();
  if (!sweepQueued) {
    sweepQueued = true;
    queueMicrotask(sweep);
  }
}

/** Closes every part's worker and drops their tiles (a document closed, tests). */
export function forgetClipDetail(): void {
  for (const [pdf, slot] of [...slots]) close(pdf, slot);
  for (const k of tileKeys) tiles.take(k)?.close?.();
  tileKeys.clear();
}
