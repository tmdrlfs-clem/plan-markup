import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RenderPayloadMap, RenderVerb } from "@/workers/render-protocol";
import { WorkerRequestError, type RenderClient } from "@/workers/rpc";

import { buildPageText } from "@/core/search/page-text";

import { applyMatrix, pageToScreen, pdfToPageMatrix, userToPageMatrix } from "@/core/render/view";

import { searchUi } from "./search-ui";
import { cursorStore } from "./status/cursor-store";
import { MIN_HIT_PX, ViewerEngine, clearDocumentViews, clearScaleCache, resetSnapLabels, type ViewerCanvases } from "./viewer-engine";
import { canvasStateOf, setTool, viewerStore, type ViewerState } from "./viewer-store";
import { buildSnapIndex } from "@/core/snap/index";
import { SEG_END_POINT, SEG_START_POINT, SEG_STRAIGHT } from "@/core/snap/extract";
import { clearSnapCache } from "./snap-controller";
import { DEFAULT_SNAP, setSnap, snapSettings } from "./status/snap-settings";
import { notifyMarkups, registerMarkupPainter, type LayerView, type MarkupPainter } from "./markup-layer";

type Call = {
  type: RenderVerb;
  reqId: number;
  payload: unknown;
  transfer?: Transferable[];
  onProgress?: (p: unknown) => void;
  resolve: (v: unknown) => void;
  reject: (e: unknown) => void;
};

/** Fake RenderClient: records requests; the test resolves them. */
class FakeClient {
  calls: Call[] = [];
  cancelled: number[] = [];
  terminated = false;
  private seq = 1;
  request<V extends RenderVerb>(type: V, payload: RenderPayloadMap[V], opts: { transfer?: Transferable[]; onProgress?: (p: unknown) => void } = {}) {
    const reqId = this.seq++;
    let resolve!: (v: unknown) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    this.calls.push({ type, reqId, payload, transfer: opts.transfer, onProgress: opts.onProgress, resolve, reject });
    return { reqId, promise };
  }
  cancel(ids: readonly number[]) {
    this.cancelled.push(...ids);
  }
  terminate() {
    this.terminated = true;
  }
  last(type: RenderVerb): Call {
    const c = this.calls.filter((x) => x.type === type).at(-1);
    if (!c) throw new Error(`no ${type} call`);
    return c;
  }
  all(type: RenderVerb): Call[] {
    return this.calls.filter((x) => x.type === type);
  }
}

const canvas = () => ({ width: 0, height: 0, getContext: () => null }) as unknown as HTMLCanvasElement;
const bitmap = (width: number, height: number) => ({ width, height, close: vi.fn() }) as unknown as ImageBitmap;
const PAGE = { width: 1000, height: 500, rotate: 0 };

function tilePayload(scale: number, extra: Record<string, unknown> = {}) {
  const width = Math.ceil(PAGE.width * scale);
  const height = Math.ceil(PAGE.height * scale);
  return { page: 1, bucket: null, col: 0, row: 0, scale, x: 0, y: 0, width, height, bitmap: bitmap(width, height), fromCache: false, renderMs: 1, waitMs: 0, ...extra };
}

let state: Partial<ViewerState>;
let frames: (() => void)[];

function setup() {
  const client = new FakeClient();
  const canvases: ViewerCanvases = { tiles: canvas(), markups: canvas(), active: canvas() };
  frames = [];
  let t = 0;
  const engine = new ViewerEngine(canvases, client as unknown as RenderClient, (patch) => Object.assign(state, patch), {
    now: () => (t += 10),
    requestFrame: (cb) => frames.push(cb),
    cancelFrame: () => undefined,
  });
  engine.setViewport(1032, 532, 1);
  return { client, engine, canvases };
}

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};
const paint = () => frames.splice(0).forEach((f) => f());
const file = (name = "a.pdf") => new File([new Uint8Array([37, 80, 68, 70])], name, { type: "application/pdf" });

beforeEach(() => {
  clearDocumentViews();
  state = { status: "loading", failedTiles: 0, content: null, error: null };
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

/** Opens a file up to the preview request (the open promise itself settles with the preview). */
async function openToPreview(client: FakeClient, engine: ViewerEngine): Promise<void> {
  void engine.open(file());
  await flush();
  client.last("render.open").resolve({ sha256: "s", pageCount: 3, pages: [PAGE], fromCache: false });
  await flush();
}

describe("ViewerEngine", () => {
  it("sizes the canvases to the viewport x DPR", () => {
    const { engine, canvases } = setup();
    engine.setViewport(800, 600, 1.5);
    expect([canvases.tiles.width, canvases.tiles.height]).toEqual([1200, 900]);
    expect([canvases.active.width, canvases.markups.height]).toEqual([1200, 900]);
  });

  it("transfers the file bytes, fits the page and asks for a fitted progressive preview", async () => {
    const { client, engine } = setup();
    await openToPreview(client, engine);
    const open = client.last("render.open");
    expect(open.transfer).toEqual([(open.payload as { bytes: ArrayBuffer }).bytes]);
    expect(state.pageCount).toBe(3);
    expect(engine.view).toEqual({ zoom: 1, centerX: 500, centerY: 250, rotation: 0 }); // (1032 - 2 x FIT_PADDING) / 1000
    expect(client.last("render.preview").payload).toEqual({ page: 1, maxWidth: 1000, maxHeight: 500, progressive: true });
  });

  it("goes ready with timings only after the complete preview is painted, and shows partials before", async () => {
    const { client, engine } = setup();
    await openToPreview(client, engine);
    const preview = client.last("render.preview");
    preview.onProgress?.({ tile: tilePayload(0.5) });
    paint();
    expect(state.status).toBe("loading");
    expect(state.timings?.firstPartialMs).toBeGreaterThan(0);
    preview.resolve({ tile: tilePayload(1), content: { hasVector: true, hasText: false, imageOnly: false } });
    await flush();
    expect(state.status).toBe("loading");
    paint();
    expect(state.status).toBe("ready");
    expect(state.timings?.firstFrameMs).toBeGreaterThan(0);
    expect(canvasStateOf(state as ViewerState)).toBe("ready");
  });

  it("requests no tiles while the preview is as sharp as the bucket (fit page)", async () => {
    const { client, engine } = setup();
    await openToPreview(client, engine);
    client.last("render.preview").resolve({ tile: tilePayload(1), content: null });
    await flush();
    vi.runAllTimers();
    expect(client.all("render.tile")).toHaveLength(0);
  });

  it("requests tiles of the bucket when the view needs more than the preview, and retries failures", async () => {
    const { client, engine } = setup();
    await openToPreview(client, engine);
    client.last("render.preview").resolve({ tile: tilePayload(1), content: null });
    await flush();
    engine.zoomBy(2); // bucket 1: 2 device px per point
    vi.runAllTimers();
    const tiles = client.all("render.tile");
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles[0].payload).toMatchObject({ page: 1, bucket: 1, scale: 2, tileSize: 512 });
    tiles[0].reject(new WorkerRequestError("render-failed", { name: "Error", message: "x" }));
    tiles[1].reject(new WorkerRequestError("cancelled", { name: "Error", message: "c" }));
    await flush();
    expect(state.failedTiles).toBe(1);
    expect(canvasStateOf({ status: "ready", content: null, failedTiles: 1, error: null })).toBe("render-error");
    const before = client.all("render.tile").length;
    engine.retryFailedTiles();
    expect(state.failedTiles).toBe(0);
    expect(client.all("render.tile").length).toBeGreaterThan(before);
  });

  it("logs tile timings only when a local perf check asked for it (window.__pmTilePerf)", async () => {
    const g = globalThis as { __pmTilePerf?: unknown[] };
    const { client, engine } = setup();
    await openToPreview(client, engine);
    client.last("render.preview").resolve({ tile: tilePayload(1), content: null });
    await flush();
    engine.zoomBy(2);
    vi.runAllTimers();
    const [first, second] = client.all("render.tile");
    first.resolve({ tile: { ...tilePayload(2), bucket: 1, width: 512, height: 512, renderMs: 17, waitMs: 3 } });
    await flush();
    g.__pmTilePerf = [];
    try {
      second.resolve({ tile: { ...tilePayload(2), bucket: 1, col: 1, width: 512, height: 512, renderMs: 21, waitMs: 40, fromCache: true } });
      await flush();
      expect(g.__pmTilePerf).toEqual([expect.objectContaining({ page: 1, bucket: 1, inView: true, fromCache: true, renderMs: 21, waitMs: 40 })]);
    } finally {
      delete g.__pmTilePerf;
    }
  });

  it("a resize at the same zoom keeps every tile: buckets are absolute (2^k device px per point)", async () => {
    const { client, engine } = setup();
    await openToPreview(client, engine);
    client.last("render.preview").resolve({ tile: tilePayload(1), content: null });
    await flush();
    engine.zoomBy(2);
    vi.runAllTimers();
    const first = client.all("render.tile");
    resolveTiles(first);
    await flush();
    const before = client.calls.length;
    // A panel toggle / window resize: same zoom, other viewport. Nothing is cancelled or re-rendered.
    engine.setViewport(900, 532, 1);
    engine.setViewport(1032, 532, 1);
    vi.runAllTimers();
    expect(client.cancelled).toEqual([]);
    expect(client.calls.length).toBe(before);
  });

  it("a DPR change keeps the tiles; the new bucket is requested at settle and stale requests cancelled there", async () => {
    const { client, engine } = setup();
    await openToPreview(client, engine);
    client.last("render.preview").resolve({ tile: tilePayload(1), content: null });
    await flush();
    engine.zoomBy(2);
    vi.runAllTimers();
    const first = client.all("render.tile");
    expect((first[0].payload as { scale: number }).scale).toBe(2);
    const pending = first.map((c) => c.reqId);
    engine.setViewport(1032, 532, 1.5); // zoom 2 x DPR 1.5 = 3 device px per point -> bucket 2
    expect(client.cancelled).toEqual([]);
    vi.runAllTimers();
    expect(client.cancelled).toEqual(expect.arrayContaining(pending));
    const next = client.all("render.tile").slice(first.length);
    expect(next.length).toBeGreaterThan(0);
    expect(next[0].payload).toMatchObject({ bucket: 2, scale: 4 });
    // A late reply for a cancelled request is dropped, not drawn.
    const late = tilePayload(2);
    first[1].resolve({ tile: late });
    await flush();
    expect(late.bitmap.close).toHaveBeenCalled();
  });

  it("scopes failed tiles to the target bucket: leaving it clears the alert, returning retries", async () => {
    const { client, engine } = setup();
    await openToPreview(client, engine);
    client.last("render.preview").resolve({ tile: tilePayload(1), content: null });
    await flush();
    engine.zoomBy(2); // bucket 1
    vi.runAllTimers();
    const first = client.all("render.tile");
    first[0].reject(new WorkerRequestError("render-failed", { name: "Error", message: "x" }));
    await flush();
    expect(state.failedTiles).toBe(1);
    const failedPayload = first[0].payload;
    engine.zoomBy(2); // bucket 2
    vi.runAllTimers();
    expect(state.failedTiles).toBe(0);
    engine.zoomBy(0.5); // back to bucket 1: the failed tile is asked for again
    vi.runAllTimers();
    const again = client.all("render.tile").filter((c) => JSON.stringify(c.payload) === JSON.stringify(failedPayload));
    expect(again).toHaveLength(2);
  });

  it("a failure arriving after the view left its bucket raises no alert", async () => {
    const { client, engine } = setup();
    await openToPreview(client, engine);
    client.last("render.preview").resolve({ tile: tilePayload(1), content: null });
    await flush();
    engine.zoomBy(2);
    vi.runAllTimers();
    const call = client.all("render.tile")[0];
    engine.zoomBy(2); // not settled yet: the request is still in flight
    call.reject(new WorkerRequestError("render-failed", { name: "Error", message: "x" }));
    await flush();
    expect(state.failedTiles).toBe(0);
  });

  it("zooms past the old 8x cap: 6400 % uses its own bucket (64 device px per point)", async () => {
    const { client, engine } = setup();
    await openToPreview(client, engine);
    client.last("render.preview").resolve({ tile: tilePayload(1), content: null });
    await flush();
    engine.zoomBy(64);
    vi.runAllTimers();
    const tiles = client.all("render.tile");
    expect(tiles[0].payload).toMatchObject({ bucket: 6, scale: 64 });
    // Only the viewport (plus a ring) is requested: 1032 x 532 px is at most 4 x 3 tiles, + ring 6 x 5.
    expect(tiles.length).toBeLessThanOrEqual(30);
  });

  it("a fatal worker failure on a tile shows the render error (Try again reopens)", async () => {
    const { client, engine } = setup();
    await openToPreview(client, engine);
    client.last("render.preview").resolve({ tile: tilePayload(1), content: null });
    await flush();
    engine.zoomBy(2);
    vi.runAllTimers();
    client.all("render.tile")[0].reject(new WorkerRequestError("worker-failed", { name: "WorkerError", message: "x" }));
    await flush();
    expect(state).toMatchObject({ status: "error", error: "render-failed" });
    expect(state.failedTiles).toBe(0);
  });

  it("maps open failures to inline file errors", async () => {
    for (const [code, expected] of [
      ["invalid-pdf", "invalid-pdf"],
      ["password-required", "password-required"],
      ["render-failed", "render-failed"],
    ] as const) {
      const { client, engine } = setup();
      const opening = engine.open(file());
      await flush();
      client.last("render.open").reject(new WorkerRequestError(code, { name: "Error", message: "x" }));
      await opening;
      expect(state).toMatchObject({ status: "error", error: expected });
    }
  });

  it("a second open cancels the first document's requests and ignores its late replies", async () => {
    const { client, engine } = setup();
    await openToPreview(client, engine);
    const firstPreview = client.last("render.preview");
    const second = engine.open(file("b.pdf"));
    expect(client.cancelled).toContain(firstPreview.reqId);
    const late = tilePayload(1);
    firstPreview.resolve({ tile: late, content: null });
    await flush();
    expect(late.bitmap.close).toHaveBeenCalled();
    client.last("render.open").resolve({ sha256: "t", pageCount: 1, pages: [PAGE], fromCache: true });
    await flush();
    expect(client.all("render.preview")).toHaveLength(2);
    void second;
  });

  it("destroy terminates the worker", () => {
    const { client, engine } = setup();
    engine.destroy();
    expect(client.terminated).toBe(true);
  });
});

type Op = { op: string; args: unknown[] };

/** A canvas whose 2D context records draw calls. */
function recordingCanvas(ops: Op[]): HTMLCanvasElement {
  const ctx = new Proxy(
    {},
    {
      get: (_t, prop: string) => (prop === "canvas" ? undefined : (...args: unknown[]) => void ops.push({ op: prop, args })),
      set: () => true,
    },
  );
  return { width: 0, height: 0, dataset: {} as DOMStringMap, getContext: () => ctx } as unknown as HTMLCanvasElement;
}

function setupRecording(budgetBytes?: number) {
  const client = new FakeClient();
  const ops: Op[] = [];
  const active: Op[] = [];
  const canvases: ViewerCanvases = { tiles: recordingCanvas(ops), markups: canvas(), active: recordingCanvas(active) };
  frames = [];
  let t = 0;
  const engine = new ViewerEngine(canvases, client as unknown as RenderClient, (patch) => Object.assign(state, patch), {
    now: () => (t += 10),
    requestFrame: (cb) => frames.push(cb),
    cancelFrame: () => undefined,
    budgetBytes,
  });
  engine.setViewport(1032, 532, 1);
  return { client, engine, ops, active, canvases };
}

/** Bitmaps drawn, in order. */
const drawn = (ops: Op[]) => ops.filter((o) => o.op === "drawImage").map((o) => o.args[0] as { width: number; height: number });

async function readyAtFit(client: FakeClient, engine: ViewerEngine) {
  await openToPreview(client, engine);
  client.last("render.preview").resolve({ tile: tilePayload(1), content: null });
  await flush();
  vi.runAllTimers();
}

function resolveTiles(calls: Call[]) {
  for (const c of calls) {
    const p = c.payload as { scale: number; col: number; row: number; tileSize: number; bucket: number };
    const w = Math.min(p.tileSize, Math.ceil(PAGE.width * p.scale) - p.col * p.tileSize);
    const h = Math.min(p.tileSize, Math.ceil(PAGE.height * p.scale) - p.row * p.tileSize);
    const tile = { page: 1, bucket: p.bucket, col: p.col, row: p.row, scale: p.scale, x: p.col * p.tileSize, y: p.row * p.tileSize };
    c.resolve({ tile: { ...tile, width: w, height: h, bitmap: bitmap(w, h), fromCache: false, renderMs: 1, waitMs: 0 } });
  }
}

describe("ViewerEngine: gestures (Story 3.2)", () => {
  it("during a gesture only redraws (coalesced to one frame); tiles are requested once it settles", async () => {
    const { client, engine } = setupRecording();
    await readyAtFit(client, engine);
    paint();
    for (let i = 0; i < 10; i++) engine.zoomBy(1.1, { x: 100, y: 100 });
    engine.panBy(30, 0);
    expect(frames).toHaveLength(1);
    expect(client.all("render.tile")).toHaveLength(0);
    vi.advanceTimersByTime(149);
    expect(client.all("render.tile")).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(client.all("render.tile").length).toBeGreaterThan(0);
  });

  it("requests visible tiles first, centre first, and cancels the stale ones of the old view", async () => {
    const { client, engine } = setupRecording();
    await readyAtFit(client, engine);
    engine.zoomBy(4); // bucket 2
    vi.runAllTimers();
    const first = client.all("render.tile");
    // The viewport centre at zoom 4 is page (500, 250) -> device (2000, 1000) -> tile (3, 1).
    expect(first[0].payload).toMatchObject({ col: 3, row: 1 });
    engine.panBy(-2000, 0); // far right: the old tiles are no longer needed
    vi.runAllTimers();
    const stale = first.map((c) => c.reqId).filter((id) => client.cancelled.includes(id));
    expect(stale.length).toBeGreaterThan(0);
  });

  it("keeps old-bucket tiles drawn underneath until the new bucket's tiles arrive", async () => {
    const { client, engine, ops } = setupRecording();
    await readyAtFit(client, engine);
    engine.zoomBy(2); // bucket 1
    vi.runAllTimers();
    resolveTiles(client.all("render.tile"));
    await flush();
    paint();
    ops.length = 0;
    engine.panBy(0, 0);
    paint();
    const bucket1 = drawn(ops).length;
    expect(bucket1).toBeGreaterThan(1); // preview + bucket-1 tiles
    ops.length = 0;
    engine.zoomBy(2); // bucket 2, nothing rendered yet
    paint();
    // The preview and the bucket-1 tiles in view are still drawn (scaled): no blank flash.
    expect(drawn(ops).length).toBeGreaterThan(1);
  });

  it("draws every tile 1:1 at whole device px at its bucket scale, abutting, for many positions", async () => {
    const { client, engine, ops } = setupRecording();
    await readyAtFit(client, engine);
    engine.zoomBy(2); // 2 device px per point: bucket 1 exactly
    vi.runAllTimers();
    for (let i = 0; i < 25; i++) {
      // Fractional pans put the page origin at every sub-pixel phase.
      engine.panBy(-37.37 - i * 0.13, -11.71 - i * 0.29);
      vi.runAllTimers();
      resolveTiles(client.all("render.tile")); // settling a promise twice is a no-op
      await flush();
      ops.length = 0;
      paint();
      const tiles = ops.filter((o) => o.op === "drawImage" && (o.args[0] as { width: number }).width !== 1000);
      expect(tiles.length).toBeGreaterThan(0);
      const lefts = new Map<number, number>();
      for (const t of tiles) {
        const [b, x, y, w, h] = t.args as [{ width: number; height: number }, number, number, number, number];
        expect([Number.isInteger(x), Number.isInteger(y), w, h]).toEqual([true, true, b.width, b.height]);
        lefts.set(x, w);
      }
      // Neighbours abut exactly: each tile's right edge is another tile's left edge (or the page edge).
      const xs = [...lefts.keys()].sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k++) expect(xs[k] + (lefts.get(xs[k]) ?? 0)).toBe(xs[k + 1]);
    }
  });

  it("draws tiles 1:1 in every view rotation (the box is the bitmap turned a quarter)", async () => {
    const { client, engine, ops } = setupRecording();
    await readyAtFit(client, engine);
    engine.zoomBy(2);
    engine.panBy(0.37, -0.61);
    vi.runAllTimers();
    resolveTiles(client.all("render.tile"));
    await flush();
    for (const delta of [90, 90, 90] as const) {
      engine.rotate(delta);
      ops.length = 0;
      paint();
      const draws = ops.filter((o) => o.op === "drawImage" && (o.args[0] as { width: number }).width !== 1000);
      expect(draws.length).toBeGreaterThan(0);
      for (const d of draws) {
        const [b, x, y, w, h] = d.args as [{ width: number; height: number }, number, number, number, number];
        // Drawn about the box centre at the bitmap's own size.
        expect([w, h, x, y]).toEqual([b.width, b.height, -b.width / 2, -b.height / 2]);
      }
      const centres = ops.filter((o) => o.op === "setTransform" && (o.args as number[])[0] !== 1).map((o) => o.args as number[]);
      for (const [, , , , e, f] of centres) {
        // A centre on a whole or half pixel: the box edges are whole device px.
        expect(Number.isInteger(e * 2) && Number.isInteger(f * 2)).toBe(true);
      }
    }
  });

  it("fit page snaps to the preview's quantised scale and draws the preview 1:1 (any window, any DPR)", async () => {
    const { client, engine, ops } = setupRecording();
    engine.setViewport(1203.4, 777.7, 1.25);
    await openToPreview(client, engine);
    const box = client.last("render.preview").payload as { maxWidth: number; maxHeight: number };
    // The worker renders at quantizeScale(min(box / page)); emulate it.
    const raw = Math.min(box.maxWidth / PAGE.width, box.maxHeight / PAGE.height);
    const scale = 2 ** (Math.ceil(Math.log2(raw) * 1024 - 1e-4) / 1024);
    client.last("render.preview").resolve({ tile: tilePayload(scale), content: null });
    await flush();
    vi.runAllTimers();
    expect(engine.view.zoom * 1.25).toBeCloseTo(scale, 12);
    expect(client.all("render.tile")).toHaveLength(0);
    for (const pan of [0, 0.3, 0.55, 0.81]) {
      engine.fitPage();
      engine.setView({ ...engine.view, centerX: engine.view.centerX + pan });
      ops.length = 0;
      paint();
      const [b, x, y, w, h] = ops.find((o) => o.op === "drawImage")!.args as [{ width: number; height: number }, number, number, number, number];
      expect([Number.isInteger(x), Number.isInteger(y), w, h]).toEqual([true, true, b.width, b.height]);
    }
  });

  it("fit page after a resize re-renders the preview for the new fit box instead of requesting tiles", async () => {
    const { client, engine } = setupRecording();
    await readyAtFit(client, engine);
    engine.setViewport(2032, 1032, 1); // fit 2 (page 1000 x 500 in 2000 x 1000)
    vi.runAllTimers();
    expect(client.all("render.preview")).toHaveLength(2);
    expect(client.last("render.preview").payload).toEqual({ page: 1, maxWidth: 2000, maxHeight: 1000, progressive: false });
    expect(client.all("render.tile")).toHaveLength(0);
    // Another resize before it lands replaces the request.
    const firstRefresh = client.last("render.preview");
    engine.setViewport(1532, 782, 1);
    vi.runAllTimers();
    expect(client.cancelled).toContain(firstRefresh.reqId);
    client.last("render.preview").resolve({ tile: tilePayload(1.5), content: null });
    await flush();
    vi.runAllTimers();
    expect(client.all("render.preview")).toHaveLength(3);
  });

  it("draws only buckets that hold tiles, and no more tiles than the viewport needs", async () => {
    const { client, engine, ops } = setupRecording();
    await readyAtFit(client, engine);
    engine.zoomBy(2);
    vi.runAllTimers();
    resolveTiles(client.all("render.tile"));
    await flush();
    const peek = vi.spyOn((engine as unknown as { cache: { peek: (k: string) => unknown } }).cache, "peek");
    ops.length = 0;
    paint();
    // Bucket 1 only: 1032 x 532 at 2 device px per point covers at most 3 x 2 tile slots.
    const keys = peek.mock.calls.map((c) => c[0]);
    expect(new Set(keys.map((k) => k.split(":")[1]))).toEqual(new Set(["1"]));
    expect(keys.length).toBeLessThanOrEqual(6);
  });

  it("rotating the view re-renders nothing and draws the same bitmaps turned a quarter", async () => {
    const { client, engine, ops } = setupRecording();
    await readyAtFit(client, engine);
    paint();
    const before = client.calls.length;
    engine.rotate(90);
    vi.runAllTimers();
    ops.length = 0;
    paint();
    expect(client.calls.length).toBe(before);
    expect(engine.view.rotation).toBe(90);
    expect(ops.some((o) => o.op === "setTransform" && (o.args as number[])[1] === 1)).toBe(true);
    // Still fitted: the page is 500 x 1000 on screen now.
    expect(engine.view.zoom).toBeCloseTo((532 - 32) / 1000, 9);
    engine.rotate(-90);
    expect(engine.view.rotation).toBe(0);
  });

  it("fit page / fit width keep fitting on resize; a zoom leaves fit mode", async () => {
    const { client, engine } = setupRecording();
    await readyAtFit(client, engine);
    engine.fitWidth();
    expect(engine.currentFitMode).toBe("width");
    engine.setViewport(2032, 532, 1);
    expect(engine.view.zoom).toBeCloseTo(2, 9); // (2032 - 32) / 1000
    engine.zoomStep(1);
    expect(engine.currentFitMode).toBeNull();
    expect(engine.view.zoom).toBeCloseTo(2 * Math.SQRT2, 9);
    engine.fitPage();
    expect(engine.view.zoom).toBeCloseTo(1, 9); // (532 - 32) / 500
  });

  it("draws the Zoom tool's rubber band on the active canvas", async () => {
    const { client, engine, active } = setupRecording();
    await readyAtFit(client, engine);
    engine.setZoomRect({ x: 10, y: 20, width: 30, height: 40 });
    paint();
    expect(active.find((o) => o.op === "strokeRect")?.args).toEqual([10.5, 20.5, 30, 40]);
    active.length = 0;
    engine.setZoomRect(null);
    paint();
    expect(active.some((o) => o.op === "strokeRect")).toBe(false);
  });

  it("publishes the zoom percent once per change and keeps each document's view in memory", async () => {
    const { client, engine, canvases } = setupRecording();
    await readyAtFit(client, engine);
    paint();
    expect(state.zoom).toBe(75); // 1 CSS px per point = 75 % of actual size (96/72)
    engine.zoomStep(1);
    paint();
    expect(state.zoom).toBe(106);
    expect(canvases.active.dataset.view).toMatch(/^1\.414213562 /);
    // The tiles still being rendered for the view, for e2e waits (review R11).
    vi.advanceTimersByTime(200);
    paint();
    expect(Number(canvases.active.dataset.pendingTiles)).toBe(engine.pendingTiles);
    expect(engine.pendingTiles).toBeGreaterThan(0);
    vi.runAllTimers();
    // Reopen the same document (same sha256): the view comes back.
    void engine.open(file());
    await flush();
    client.last("render.open").resolve({ sha256: "s", pageCount: 1, pages: [PAGE], fromCache: true });
    await flush();
    expect(engine.view.zoom).toBeCloseTo(Math.SQRT2, 9);
    // Another document starts at fit page.
    void engine.open(file("b.pdf"));
    await flush();
    client.last("render.open").resolve({ sha256: "other", pageCount: 1, pages: [PAGE], fromCache: false });
    await flush();
    expect(engine.view.zoom).toBeCloseTo(1, 9);
  });
});

describe("ViewerEngine: the same pages again (White-out, founder 2026-12-10)", () => {
  /** Opens, zooms in twice and draws the view's tiles; returns the view. */
  async function zoomedIn(client: FakeClient, engine: ViewerEngine) {
    await readyAtFit(client, engine);
    engine.zoomStep(1);
    engine.zoomStep(1);
    paint();
    vi.runAllTimers();
    resolveTiles(client.all("render.tile"));
    await flush();
    paint();
    return { ...engine.view };
  }

  async function reopen(client: FakeClient, engine: ViewerEngine) {
    void engine.open(file("a.pdf"), undefined, { keepView: true });
    await flush();
    client.last("render.open").resolve({ sha256: "whited", pageCount: 3, pages: [PAGE, PAGE, PAGE], fromCache: false });
    await flush();
  }

  it("keeps the page, zoom and position, and the old frame stays up until the new tiles are in", async () => {
    const held: Op[] = [];
    const heldCanvas = recordingCanvas(held);
    vi.stubGlobal("document", { createElement: () => heldCanvas });
    try {
      const { client, engine, ops } = setupRecording();
      const before = await zoomedIn(client, engine);
      const tilesBefore = client.all("render.tile").length;
      await reopen(client, engine);
      // The frame on screen was kept (the sheet, then the markups over it).
      expect(held.filter((o) => o.op === "drawImage")).toHaveLength(2);
      expect(engine.view).toEqual(before);
      ops.length = 0;
      paint();
      expect(ops.some((o) => o.op === "drawImage" && o.args[0] === heldCanvas)).toBe(true);
      // The new preview is in: still the old frame (the preview is blurrier than the view).
      client.last("render.preview").resolve({ tile: tilePayload(1), content: null });
      await flush();
      // The settle asks for the view's tiles (not the hold's few-second limit).
      vi.advanceTimersByTime(200);
      ops.length = 0;
      paint();
      expect(state.status).toBe("ready");
      expect(ops.some((o) => o.op === "drawImage" && o.args[0] === heldCanvas)).toBe(true);
      // The new tiles for the view are in: the new drawing alone.
      const fresh = client.all("render.tile").slice(tilesBefore);
      expect(fresh.length).toBeGreaterThan(0);
      resolveTiles(fresh);
      await flush();
      ops.length = 0;
      paint();
      expect(ops.some((o) => o.op === "drawImage" && o.args[0] === heldCanvas)).toBe(false);
      expect(drawn(ops).length).toBeGreaterThan(0);
      expect(engine.view).toEqual(before);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("the old frame goes as soon as the view moves, and after a few seconds at most", async () => {
    const heldCanvas = recordingCanvas([]);
    vi.stubGlobal("document", { createElement: () => heldCanvas });
    try {
      const { client, engine, ops } = setupRecording();
      await zoomedIn(client, engine);
      await reopen(client, engine);
      client.last("render.preview").resolve({ tile: tilePayload(1), content: null });
      await flush();
      engine.zoomStep(1);
      ops.length = 0;
      paint();
      expect(ops.some((o) => o.op === "drawImage" && o.args[0] === heldCanvas)).toBe(false);
      // Another page: the frame goes at once.
      await reopen(client, engine);
      engine.goToPage(1);
      ops.length = 0;
      paint();
      expect(ops.some((o) => o.op === "drawImage" && o.args[0] === heldCanvas)).toBe(false);
      engine.goToPage(0);
      // A tile that never comes: the frame goes after HOLD_MAX_MS.
      await reopen(client, engine);
      ops.length = 0;
      paint();
      expect(ops.some((o) => o.op === "drawImage" && o.args[0] === heldCanvas)).toBe(true);
      vi.advanceTimersByTime(6000);
      ops.length = 0;
      paint();
      expect(ops.some((o) => o.op === "drawImage" && o.args[0] === heldCanvas)).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("without keepView a new document starts at fit page", async () => {
    const { client, engine } = setupRecording();
    await zoomedIn(client, engine);
    void engine.open(file("b.pdf"));
    await flush();
    client.last("render.open").resolve({ sha256: "b", pageCount: 1, pages: [PAGE], fromCache: false });
    await flush();
    expect(engine.view.zoom).toBeCloseTo(1, 9);
  });
});

describe("ViewerEngine: memory warning (AC 5)", () => {
  it("warns once when the visible tiles do not fit the budget, never before", async () => {
    // Bucket 1 at 1032 x 532: about 8 visible 512 px tiles (8 MB); the budget holds 2 MB.
    const { client, engine } = setupRecording(2 * 1024 * 1024);
    await readyAtFit(client, engine);
    expect(state.memoryPressure).toBeFalsy();
    engine.zoomBy(2);
    vi.runAllTimers();
    expect(state.memoryPressure).toBe(true);
    const requested = client.all("render.tile").length;
    expect(requested).toBeGreaterThan(0);
    expect(requested).toBeLessThan(4); // stops at the budget instead of evicting its own tiles
  });

  it("stays quiet when the budget holds the view", async () => {
    const { client, engine } = setupRecording();
    await readyAtFit(client, engine);
    engine.zoomBy(8);
    vi.runAllTimers();
    resolveTiles(client.all("render.tile"));
    await flush();
    expect(state.memoryPressure).toBeFalsy();
  });
});

describe("canvasStateOf", () => {
  it("covers loading, ready, image-only and render error", () => {
    const base = { content: null, failedTiles: 0, error: null };
    expect(canvasStateOf({ ...base, status: "loading" })).toBe("loading");
    expect(canvasStateOf({ ...base, status: "ready" })).toBe("ready");
    expect(canvasStateOf({ ...base, status: "ready", content: { hasVector: false, hasText: false, imageOnly: true } })).toBe("image-only");
    expect(canvasStateOf({ ...base, status: "error", error: "invalid-pdf" })).toBe("render-error");
  });
});

describe("ViewerEngine: pages (Story 3.3)", () => {
  const PAGES = [PAGE, { width: 500, height: 1000, rotate: 0 }, { width: 1000, height: 500, rotate: 90 }];

  async function openPages(client: FakeClient, engine: ViewerEngine, pageLabels: string[] | null = null, sha = "multi") {
    void engine.open(file());
    await flush();
    client.last("render.open").resolve({ sha256: sha, pageCount: PAGES.length, pages: PAGES, pageLabels, fromCache: false });
    await flush();
  }

  async function resolvePreview(client: FakeClient, scale = 1, content: unknown = null) {
    client.last("render.preview").resolve({ tile: tilePayload(scale), content });
    await flush();
  }

  it("goToPage cancels the old page's work, fits the new page and renders its preview, then tiles", async () => {
    const { client, engine } = setupRecording();
    await openPages(client, engine);
    await resolvePreview(client, 1, { hasVector: true, hasText: false, imageOnly: false });
    paint();
    expect(state.status).toBe("ready");
    engine.zoomBy(2);
    vi.runAllTimers();
    const tiles = client.all("render.tile").map((c) => c.reqId);
    expect(tiles.length).toBeGreaterThan(0);
    engine.goToPage(1);
    expect(client.cancelled).toEqual(expect.arrayContaining(tiles));
    expect(state.pageIndex).toBe(1);
    expect(state.content).toBeNull(); // page 2's flags are not known yet
    expect(client.last("render.preview").payload).toMatchObject({ page: 2, progressive: true });
    expect(engine.currentFitMode).toBe("page");
    expect(engine.view.zoom).toBeCloseTo((532 - 32) / 1000, 9); // 500 x 1000 page in 1032 x 532
    await resolvePreview(client, 0.5, { hasVector: false, hasText: false, imageOnly: true });
    expect(state.content).toMatchObject({ imageOnly: true });
    expect(state.status).toBe("ready");
  });

  it("coming back shows the page's kept preview at once and restores its own view", async () => {
    const { client, engine } = setupRecording();
    await openPages(client, engine);
    await resolvePreview(client, 1, { hasVector: true, hasText: false, imageOnly: false });
    engine.zoomStep(1);
    const page1View = engine.view;
    engine.goToPage(1);
    await resolvePreview(client, 0.5);
    const previews = client.all("render.preview").length;
    engine.goToPage(0);
    expect(client.all("render.preview")).toHaveLength(previews); // kept in the LRU, not re-rendered
    expect(engine.view).toEqual(page1View);
    expect(engine.currentFitMode).toBeNull();
    expect(state.content).toMatchObject({ hasVector: true });
  });

  it("a page visited first opens at the current fit mode", async () => {
    const { client, engine } = setupRecording();
    await openPages(client, engine);
    await resolvePreview(client);
    engine.fitWidth();
    engine.goToPage(1);
    expect(engine.currentFitMode).toBe("width");
    expect(engine.view.zoom).toBeCloseTo((1032 - 32) / 500, 9);
  });

  it("rapid page changes cancel the stale previews: only the last page renders", async () => {
    const { client, engine } = setupRecording();
    await openPages(client, engine);
    await resolvePreview(client);
    engine.goToPage(1);
    const second = client.last("render.preview");
    engine.goToPage(2);
    expect(client.cancelled).toContain(second.reqId);
    // A late reply for page 2 is dropped.
    const late = tilePayload(0.5);
    second.resolve({ tile: late, content: null });
    await flush();
    expect(late.bitmap.close).toHaveBeenCalled();
    expect(client.last("render.preview").payload).toMatchObject({ page: 3 });
  });

  it("ignores out-of-range and same-page requests", async () => {
    const { client, engine } = setupRecording();
    await openPages(client, engine);
    await resolvePreview(client);
    const calls = client.calls.length;
    for (const i of [-1, 0, 3, 1.5]) engine.goToPage(i);
    expect(client.calls.length).toBe(calls);
    expect(engine.currentPage).toBe(0);
  });

  it("asks the worker for the sheet number of pages without a page label, once each", async () => {
    const { client, engine } = setupRecording();
    await openPages(client, engine, ["1", "FP-201", "3"]);
    await resolvePreview(client);
    expect(client.all("render.sheetLabel")).toHaveLength(0); // only after the settle's tile requests
    vi.runAllTimers();
    const asked = client.all("render.sheetLabel");
    expect(asked.map((c) => c.payload)).toEqual([{ page: 1 }]);
    asked[0].resolve({ label: "S-101" });
    await flush();
    expect(state.sheetLabels).toEqual({ 0: "S-101" });
    expect(state.pageLabels).toEqual(["1", "FP-201", "3"]);
    engine.goToPage(1); // labelled: nothing to detect
    await resolvePreview(client);
    vi.runAllTimers();
    expect(client.all("render.sheetLabel")).toHaveLength(1);
    engine.goToPage(0); // kept preview: already asked
    vi.runAllTimers();
    expect(client.all("render.sheetLabel")).toHaveLength(1);
  });

  it("the panel's sheet-number lookups are shared and cancelled when the last row leaves; the engine's own is pinned", async () => {
    const { client, engine } = setupRecording();
    await openPages(client, engine);
    await resolvePreview(client);
    // Page 3 (index 2): two holders share one worker job; the last release cancels it.
    const a = engine.sheetLabel(2);
    const b = engine.sheetLabel(2);
    const third = client.all("render.sheetLabel");
    expect(third.map((c) => c.payload)).toEqual([{ page: 3 }]);
    a();
    a(); // a second release of the same holder is a no-op
    expect(client.cancelled).not.toContain(third[0].reqId);
    b();
    expect(client.cancelled).toContain(third[0].reqId);
    expect(engine.pendingSheetLabels).toBe(0);
    third[0].reject(new WorkerRequestError("cancelled", { name: "Error", message: "c" }));
    await flush();
    // A later visit asks again.
    const again = engine.sheetLabel(2);
    expect(client.all("render.sheetLabel")).toHaveLength(2);
    again();
    // The shown page: the engine's settle pins the lookup, a row leaving does not cancel it.
    const row = engine.sheetLabel(0);
    vi.runAllTimers();
    const first = client.all("render.sheetLabel").at(-1)!;
    expect(first.payload).toEqual({ page: 1 });
    row();
    expect(client.cancelled).not.toContain(first.reqId);
    first.resolve({ label: "S-101" });
    await flush();
    expect(state.sheetLabels?.[0]).toBe("S-101");
    // Answered: nothing more to ask.
    engine.sheetLabel(0)();
    expect(client.all("render.sheetLabel")).toHaveLength(3);
  });

  it("asks for the sheet number after the page's tile requests", async () => {
    const { client, engine } = setupRecording();
    await openPages(client, engine);
    await resolvePreview(client);
    engine.zoomBy(4);
    vi.runAllTimers();
    const types = client.calls.map((c) => c.type).filter((t) => t === "render.tile" || t === "render.sheetLabel");
    expect(types.at(-1)).toBe("render.sheetLabel");
    expect(types.filter((t) => t === "render.tile").length).toBeGreaterThan(0);
  });

  it("a page that cannot be drawn fails alone: the document stays open, Retry asks again", async () => {
    const { client, engine } = setupRecording();
    await openPages(client, engine);
    await resolvePreview(client, 1, { hasVector: true, hasText: false, imageOnly: false });
    paint();
    engine.goToPage(1);
    client.last("render.preview").reject(new WorkerRequestError("render-failed", { name: "Error", message: "broken page" }));
    await flush();
    expect(state.status).toBe("ready");
    expect(state.error).toBeNull();
    expect(state).toMatchObject({ failedTiles: 1, pageFailed: true, pageIndex: 1 });
    // Retry re-requests the page's preview.
    engine.retryFailedTiles();
    expect(state).toMatchObject({ failedTiles: 0, pageFailed: false });
    expect(client.last("render.preview").payload).toMatchObject({ page: 2 });
    client.last("render.preview").reject(new WorkerRequestError("render-failed", { name: "Error", message: "still broken" }));
    await flush();
    // The other pages stay reachable.
    engine.goToPage(0);
    expect(state).toMatchObject({ failedTiles: 0, pageFailed: false, pageIndex: 0, status: "ready" });
  });

  it("a worker crash still fails the whole document", async () => {
    const { client, engine } = setupRecording();
    await openPages(client, engine);
    await resolvePreview(client);
    engine.goToPage(1);
    client.last("render.preview").reject(new WorkerRequestError("worker-failed", { name: "Error", message: "gone" }));
    await flush();
    expect(state.status).toBe("error");
  });

  it("a late preview reply of the previous document does not set the new document's content flags", async () => {
    const { client, engine } = setupRecording();
    await openPages(client, engine, null, "first");
    const stale = client.last("render.preview");
    await openPages(client, engine, null, "second");
    await resolvePreview(client, 1, { hasVector: true, hasText: false, imageOnly: false });
    stale.resolve({ tile: tilePayload(1), content: { hasVector: false, hasText: false, imageOnly: true } });
    await flush();
    engine.goToPage(1);
    engine.goToPage(0); // page 1's flags of the second document
    expect(state.content).toMatchObject({ imageOnly: false });
  });

  it("reopening the document comes back to the page it was left on", async () => {
    const { client, engine } = setupRecording();
    await openPages(client, engine);
    await resolvePreview(client);
    engine.goToPage(2);
    await resolvePreview(client);
    vi.runAllTimers();
    await openPages(client, engine);
    expect(engine.currentPage).toBe(2);
    expect(state.pageIndex).toBe(2);
    expect(client.last("render.preview").payload).toMatchObject({ page: 3 });
  });
});

describe("ViewerEngine: thumbnails (Story 3.4)", () => {
  const PAGES = [PAGE, { width: 500, height: 1000, rotate: 0 }, { width: 1000, height: 500, rotate: 90 }];
  const BOX = { width: 200, height: 150 };

  async function openPages(client: FakeClient, engine: ViewerEngine, sha = "thumbs") {
    void engine.open(file());
    await flush();
    client.last("render.open").resolve({ sha256: sha, pageCount: PAGES.length, pages: PAGES, pageLabels: null, fromCache: false });
    await flush();
  }

  const thumbReply = (width: number, height: number) => ({ tile: { ...tilePayload(0.2), width, height, bitmap: bitmap(width, height) } });

  afterEach(() => vi.unstubAllGlobals());

  it("publishes the page sizes and the document id for the panel", async () => {
    const { client, engine } = setupRecording();
    await openPages(client, engine);
    expect(state.pages).toEqual(PAGES);
    expect(state.documentId).toBe("thumbs");
  });

  it("renders a missing thumbnail in the worker, then serves it from memory", async () => {
    const { client, engine } = setupRecording();
    await openPages(client, engine);
    const listener = vi.fn();
    engine.thumbnail(1, BOX, listener);
    expect(client.last("render.thumbnail").payload).toEqual({ page: 2, widthPx: 200, heightPx: 150 });
    const reply = thumbReply(75, 150);
    client.last("render.thumbnail").resolve(reply);
    await flush();
    expect(listener).toHaveBeenCalledWith({ bitmap: reply.tile.bitmap });
    const again = vi.fn();
    engine.thumbnail(1, BOX, again);
    expect(again).toHaveBeenCalledWith({ bitmap: reply.tile.bitmap }); // synchronously, no new request
    expect(client.all("render.thumbnail")).toHaveLength(1);
    expect(engine.pendingThumbnails).toBe(0);
  });

  it("listeners of the same thumbnail share one request; it is cancelled when the last one leaves", async () => {
    const { client, engine } = setupRecording();
    await openPages(client, engine);
    const a = engine.thumbnail(2, BOX, vi.fn());
    const b = engine.thumbnail(2, BOX, vi.fn());
    expect(client.all("render.thumbnail")).toHaveLength(1);
    const reqId = client.last("render.thumbnail").reqId;
    a();
    expect(client.cancelled).not.toContain(reqId);
    b();
    expect(client.cancelled).toContain(reqId);
    expect(engine.pendingThumbnails).toBe(0);
  });

  it("clamps the box to the worker's limits and ignores pages out of range", async () => {
    const { client, engine } = setupRecording();
    await openPages(client, engine);
    engine.thumbnail(0, { width: 4000.4, height: 3.2 }, vi.fn());
    expect(client.last("render.thumbnail").payload).toEqual({ page: 1, widthPx: 2048, heightPx: 16 });
    const listener = vi.fn();
    for (const i of [-1, 3, 0.5]) engine.thumbnail(i, BOX, listener);
    expect(client.all("render.thumbnail")).toHaveLength(1);
    expect(listener).not.toHaveBeenCalled();
  });

  it("reuses the page's finished preview when it is large enough (no worker request)", async () => {
    const resized = bitmap(200, 100);
    const create = vi.fn(async () => resized);
    vi.stubGlobal("createImageBitmap", create);
    const { client, engine } = setupRecording();
    await openPages(client, engine);
    client.last("render.preview").resolve({ tile: tilePayload(1), content: null }); // 1000 x 500 preview of page 1
    await flush();
    const listener = vi.fn();
    engine.thumbnail(0, BOX, listener);
    await flush();
    expect(create).toHaveBeenCalledWith(expect.anything(), { resizeWidth: 200, resizeHeight: 100, resizeQuality: "high" });
    expect(listener).toHaveBeenCalledWith({ bitmap: resized });
    expect(client.all("render.thumbnail")).toHaveLength(0);
  });

  it("a failed thumbnail reports an error; a later request asks again", async () => {
    const { client, engine } = setupRecording();
    await openPages(client, engine);
    const listener = vi.fn();
    engine.thumbnail(1, BOX, listener);
    client.last("render.thumbnail").reject(new WorkerRequestError("render-failed", { name: "Error", message: "x" }));
    await flush();
    expect(listener).toHaveBeenCalledWith({ error: true });
    engine.thumbnail(1, BOX, vi.fn());
    expect(client.all("render.thumbnail")).toHaveLength(2);
  });

  it("a page change does not cancel thumbnails; a new document does, and drops late replies", async () => {
    const { client, engine } = setupRecording();
    await openPages(client, engine, "first");
    const listener = vi.fn();
    engine.thumbnail(2, BOX, listener);
    const call = client.last("render.thumbnail");
    engine.goToPage(1);
    expect(client.cancelled).not.toContain(call.reqId);
    await openPages(client, engine, "second");
    expect(client.cancelled).toContain(call.reqId);
    const late = thumbReply(200, 100);
    call.resolve(late);
    await flush();
    expect(listener).not.toHaveBeenCalled();
    expect(late.tile.bitmap.close).toHaveBeenCalled();
  });
});

describe("ViewerEngine: background tab (Story 3.5)", () => {
  it("suspended, it draws nothing and cancels its tile work; resumed, it draws at once and settles", async () => {
    const { client, engine, ops } = setupRecording();
    await readyAtFit(client, engine);
    paint();
    engine.zoomBy(4);
    vi.runAllTimers();
    const tiles = client.all("render.tile").map((c) => c.reqId);
    expect(tiles.length).toBeGreaterThan(0);
    const view = engine.view;
    engine.suspend();
    expect(engine.isSuspended).toBe(true);
    expect(client.cancelled).toEqual(expect.arrayContaining(tiles));
    expect(engine.pendingTiles).toBe(0);
    // No frames, no settles while in the background (this fake cancelFrame keeps cancelled frames).
    frames.length = 0;
    ops.length = 0;
    engine.zoomBy(2);
    expect(frames).toHaveLength(0);
    vi.runAllTimers();
    expect(client.all("render.tile")).toHaveLength(tiles.length);
    engine.zoomBy(0.5);
    // Back: the same view, drawn synchronously, and the visible tiles asked for again.
    engine.resume();
    expect(engine.view).toEqual(view);
    expect(drawn(ops).length).toBeGreaterThan(0);
    vi.runAllTimers();
    expect(client.all("render.tile").length).toBeGreaterThan(tiles.length);
  });

  it("a document loading in the background reports ready once its preview arrives", async () => {
    const { client, engine } = setupRecording();
    await openToPreview(client, engine);
    engine.suspend();
    frames.length = 0;
    client.last("render.preview").resolve({ tile: tilePayload(1), content: null });
    await flush();
    expect(state.status).toBe("ready");
    expect(frames).toHaveLength(0);
  });

  it("a smaller tile budget evicts at once, without a memory warning", async () => {
    const { client, engine } = setupRecording();
    await readyAtFit(client, engine);
    engine.zoomBy(4);
    vi.runAllTimers();
    resolveTiles(client.all("render.tile"));
    await flush();
    expect(engine.tileBytes).toBeGreaterThan(0);
    state.memoryPressure = false;
    engine.suspend();
    engine.setTileBudget(0);
    expect(engine.tileBytes).toBe(0);
    expect(engine.tileBudget).toBe(0);
    expect(state.memoryPressure).toBe(false);
  });
});

describe("ViewerEngine: search (Story 3.6)", () => {
  async function openTwoPages(client: FakeClient, engine: ViewerEngine) {
    void engine.open(file());
    await flush();
    client.last("render.open").resolve({ sha256: "s", pageCount: 2, pages: [PAGE, PAGE], fromCache: false });
    await flush();
    client.last("render.preview").resolve({ tile: tilePayload(1), content: null });
    await flush();
    paint();
  }

  const text = (str: string, x: number, y: number) => {
    const items = [{ str, x, y, width: str.length * 6, fontSize: 10, quad: [x, y + 2, x + str.length * 6, y + 2, x + str.length * 6, y - 8, x, y - 8] as const, eol: false }];
    return { items, index: buildPageText(items) };
  };

  afterEach(() => searchUi.setState({ panelOpen: false }));

  it("reveals a small rectangle: zooms in to MIN_HIT_PX and centres it; one already in view is left alone", async () => {
    const { client, engine } = setup();
    await openTwoPages(client, engine);
    const before = engine.view;
    // 40 x 30 pt in the middle of the page at zoom 1: in view and large enough.
    engine.revealRect({ x: 400, y: 200, width: 40, height: 30 });
    expect(engine.view).toEqual(before);
    // A long phrase of 10 pt text: its text height decides (10 px < 24), not its box.
    engine.revealRect({ x: 400, y: 200, width: 200, height: 30 }, 30);
    expect(engine.view).toEqual(before);
    // 5 pt tall at zoom 1 is 5 px: zoom x 24 / 5, centred on it.
    engine.revealRect({ x: 900, y: 450, width: 30, height: 5 });
    expect(engine.view.zoom).toBeCloseTo((before.zoom * MIN_HIT_PX) / 5, 6);
    expect(engine.currentFitMode).toBeNull();
    // Out of view at the new zoom: centred without zooming further.
    const zoom = engine.view.zoom;
    engine.revealRect({ x: 10, y: 10, width: 30, height: 10 });
    expect(engine.view.zoom).toBe(zoom);
    expect(engine.view.centerX).toBeGreaterThan(10); // clamped to the page edge area, not beyond
  });

  it("searches the document's text through render.text, moves to hits across pages, and draws highlights while the panel is open", async () => {
    const fills: string[] = [];
    const strokes: string[] = [];
    const ctx = {
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      fill: () => fills.push(String(ctx.fillStyle)),
      stroke: () => strokes.push(String(ctx.strokeStyle)),
      strokeRect: vi.fn(),
      setLineDash: vi.fn(),
    };
    const { client, engine, canvases } = setup();
    (canvases.active as unknown as { getContext: () => unknown }).getContext = () => ctx;
    await openTwoPages(client, engine);
    searchUi.setState({ panelOpen: true });
    engine.search.setQuery("valve");
    engine.search.flush();
    const texts = client.all("render.text");
    expect(texts.map((c) => c.payload)).toEqual([{ page: 1 }, { page: 2 }]);
    texts[0].resolve(text("NOTES", 100, 100));
    texts[1].resolve(text("VALVE", 500, 300));
    await flush();
    await vi.advanceTimersByTimeAsync(1);
    expect(engine.search.store.getState().hits).toHaveLength(1);
    engine.search.step(1);
    expect(engine.currentPage).toBe(1);
    paint();
    // Revu/Acrobat-style yellow, the current hit amber with a dark outline; never the accent (review R4).
    expect(fills).toEqual(["rgba(255, 214, 0, 0.4)", "rgba(255, 170, 0, 0.6)"]);
    expect(strokes).toEqual(["#8a5a00"]);
    // Panel closed: no highlights.
    fills.length = 0;
    searchUi.setState({ panelOpen: false });
    paint();
    expect(fills).toHaveLength(0);
  });

  it("a background tab cancels its text requests; a new document drops the texts but keeps the query", async () => {
    const { client, engine } = setup();
    await openTwoPages(client, engine);
    engine.search.setQuery("x");
    engine.search.flush();
    const ids = client.all("render.text").map((c) => c.reqId);
    engine.suspend();
    expect(client.cancelled).toEqual(expect.arrayContaining(ids));
    engine.resume();
    expect(client.all("render.text")).toHaveLength(4);
    void engine.open(file("b.pdf"));
    await flush();
    expect(engine.search.store.getState()).toMatchObject({ query: "x", hits: [], pageCount: 0 });
  });

  describe("status bar cursor (Story 3.7)", () => {
    const cursor = () => cursorStore.getState().point;

    it("publishes the point under the pointer in PDF units (origin bottom-left), once per frame; null off the page", async () => {
      const { client, engine } = setup();
      await readyAtFit(client, engine);
      paint();
      // Fit: page (0, 0) is at screen (16, 16), 1 CSS px per point.
      engine.pointerAt({ x: 116, y: 116 });
      engine.pointerAt({ x: 117, y: 116 });
      expect(frames).toHaveLength(1); // one frame for both moves
      paint();
      expect(cursor()).toEqual({ x: 101, y: 400 });
      engine.pointerAt({ x: 5, y: 5 });
      paint();
      expect(cursor()).toBeNull();
      engine.pointerAt({ x: 116, y: 116 });
      paint();
      engine.pointerAt(null);
      paint();
      expect(cursor()).toBeNull();
    });

    it("is independent of the view's zoom and rotation, and follows a pan under a still pointer", async () => {
      const { client, engine } = setup();
      await readyAtFit(client, engine);
      engine.rotate(90);
      engine.zoomBy(2);
      const at = pageToScreen(engine.view, engine.viewportSize, { x: 300, y: 200 });
      engine.pointerAt(at);
      paint();
      expect(cursor()!.x).toBeCloseTo(300, 6);
      expect(cursor()!.y).toBeCloseTo(300, 6); // 500 - 200
      engine.panBy(10, 0);
      paint();
      expect(cursor()!.y).not.toBeCloseTo(300, 3);
    });

    it("uses the page's /Rotate: PDF user space of the unrotated page", async () => {
      const { client, engine } = setup();
      const rotated = { width: 500, height: 1000, rotate: 90 };
      void engine.open(file());
      await flush();
      client.last("render.open").resolve({ sha256: "r", pageCount: 1, pages: [rotated], fromCache: false });
      await flush();
      client.last("render.preview").resolve({ tile: tilePayload(1), content: null });
      await flush();
      vi.runAllTimers();
      const user = { x: 700, y: 120 };
      const pagePoint = applyMatrix(pdfToPageMatrix(rotated), user);
      engine.pointerAt(pageToScreen(engine.view, engine.viewportSize, pagePoint));
      paint();
      expect(cursor()!.x).toBeCloseTo(700, 6);
      expect(cursor()!.y).toBeCloseTo(120, 6);
    });

    it("is PDF user space for a page box off the origin with a UserUnit (review R1: L17's box is centred on 0, 0)", async () => {
      const { client, engine } = setup();
      // User box [-500, -250, 500, 250] at UserUnit 2: page space 2000 x 1000 pt, /Rotate 90 -> 1000 x 2000.
      const page = { width: 1000, height: 2000, rotate: 90, view: [-500, -250, 500, 250] as [number, number, number, number], userUnit: 2 };
      void engine.open(file());
      await flush();
      client.last("render.open").resolve({ sha256: "u", pageCount: 1, pages: [page], fromCache: false });
      await flush();
      client.last("render.preview").resolve({ tile: tilePayload(1), content: null });
      await flush();
      vi.runAllTimers();
      for (const user of [
        { x: -500, y: -250 },
        { x: 120, y: -40 },
      ]) {
        engine.pointerAt(pageToScreen(engine.view, engine.viewportSize, applyMatrix(userToPageMatrix(page), user)));
        paint();
        expect(cursor()!.x).toBeCloseTo(user.x, 6);
        expect(cursor()!.y).toBeCloseTo(user.y, 6);
      }
    });

    it("zooms to a percentage of actual size about the centre (the zoom menu)", async () => {
      const { client, engine } = setup();
      await readyAtFit(client, engine);
      const { centerX, centerY } = engine.view;
      engine.zoomToPercent(200);
      expect(engine.view.zoom).toBeCloseTo((2 * 96) / 72, 9);
      expect(engine.view.centerX).toBeCloseTo(centerX, 6);
      expect(engine.view.centerY).toBeCloseTo(centerY, 6);
      engine.zoomToPercent(0);
      expect(engine.view.zoom).toBeCloseTo((2 * 96) / 72, 9);
    });

    it("a background tab clears the readout and publishes nothing", async () => {
      const { client, engine } = setup();
      await readyAtFit(client, engine);
      engine.pointerAt({ x: 116, y: 116 });
      paint();
      expect(cursor()).not.toBeNull();
      engine.suspend();
      expect(cursor()).toBeNull();
      engine.pointerAt({ x: 116, y: 116 });
      expect(frames).toHaveLength(0);
      expect(cursor()).toBeNull();
    });
  });
});

describe("snapping (Story 4.1)", () => {
  // PAGE is 1000 x 500 pt with no box: user (x, y) is page (x, 500 - y); at fit page (0, 0) is screen (16, 16).
  const LINE = SEG_START_POINT | SEG_END_POINT | SEG_STRAIGHT;
  const rect = () =>
    buildSnapIndex({
      coords: new Float64Array([100, 100, 300, 100, 300, 100, 300, 250, 300, 250, 100, 250, 100, 250, 100, 100]),
      flags: new Uint8Array([LINE, LINE, LINE, LINE]),
      count: 4,
      truncated: false,
    });
  const screenOf = (x: number, y: number) => ({ x: 16 + x, y: 16 + (500 - y) });
  const cursor = () => cursorStore.getState().point;

  beforeEach(() => {
    clearSnapCache();
    resetSnapLabels();
    snapSettings.setState(DEFAULT_SNAP, true);
  });
  afterEach(() => setTool("select"));

  async function ready() {
    const r = setupRecording();
    await readyAtFit(r.client, r.engine);
    const build = r.client.last("snap.buildIndex");
    expect(build.payload).toEqual({ page: 1 });
    build.resolve({ ...rect(), opListMs: 5, extractMs: 1, buildMs: 1 });
    await flush();
    return r;
  }

  it("asks the worker for the page's index once the page has settled, then the next page", async () => {
    const r = setupRecording();
    await readyAtFit(r.client, r.engine);
    expect(r.client.all("snap.buildIndex")).toHaveLength(1);
    r.client.last("snap.buildIndex").resolve({ ...rect(), opListMs: 5, extractMs: 1, buildMs: 1 });
    await flush();
    // The document has one page: no neighbour to build (snap-controller.test covers neighbours).
    expect(r.client.all("snap.buildIndex")).toHaveLength(1);
    expect(r.engine.snap.has(0)).toBe(true);
    expect(r.canvases.active.dataset.snapIndex).toBe("4");
  });

  it("with Length the cursor snaps (endpoint first) and the glyph is drawn; Select never snaps", async () => {
    const { engine, active, canvases } = await ready();
    engine.pointerAt(screenOf(102, 103));
    paint();
    expect(cursor()!.x).toBeCloseTo(102, 6); // Select: raw
    expect(canvases.active.dataset.snap).toBeUndefined();
    setTool("length");
    active.length = 0;
    engine.pointerAt(screenOf(102, 103));
    paint();
    expect(cursor()).toEqual({ x: 100, y: 100 });
    expect(canvases.active.dataset.snap).toBe("endpoint 100.00 100.00");
    expect(active.some((o) => o.op === "rect")).toBe(true); // the endpoint square
    // Midpoint of the bottom edge, on-line elsewhere.
    engine.pointerAt(screenOf(201, 104));
    paint();
    expect(canvases.active.dataset.snap).toBe("midpoint 200.00 100.00");
    engine.pointerAt(screenOf(150, 104));
    paint();
    expect(canvases.active.dataset.snap).toBe("on-line 150.00 100.00");
    expect(engine.getSnappedPoint()).toEqual({ x: 150, y: 100, type: "on-line" });
  });

  it("shows each type's name only the first time this session", async () => {
    const { engine, active } = await ready();
    setTool("length");
    const labels = () => active.filter((o) => o.op === "fillText").map((o) => o.args[0]);
    engine.pointerAt(screenOf(102, 103));
    paint();
    expect(labels()).toEqual(["Endpoint"]);
    engine.pointerAt(screenOf(150, 160));
    paint();
    engine.pointerAt(screenOf(298, 248));
    paint();
    expect(labels()).toEqual(["Endpoint"]); // the second endpoint: no name
  });

  it("Alt suspends snapping; the content toggle off disables it", async () => {
    const { engine } = await ready();
    setTool("length");
    engine.pointerAt(screenOf(102, 103), { alt: true, shift: false });
    paint();
    expect(cursor()!.x).toBeCloseTo(102, 6);
    engine.setSnapModifiers({ alt: false, shift: false });
    paint();
    expect(cursor()).toEqual({ x: 100, y: 100 });
    setSnap("content", false);
    engine.pointerAt(screenOf(102, 104));
    paint();
    expect(cursor()!.y).toBeCloseTo(104, 6);
  });

  it("a click sets the 'from' point; Shift holds the direction to 45° steps and gives perpendicular snaps; Esc clears", async () => {
    const { engine, canvases } = await ready();
    setTool("length");
    engine.pointerAt(screenOf(101, 101));
    paint();
    engine.snapClick();
    expect(engine.snapFromPoint).toEqual({ x: 100, y: 100 });
    // Nearly horizontal to the right with Shift: exactly horizontal.
    engine.pointerAt(screenOf(180, 110), { alt: false, shift: true });
    paint();
    expect(cursor()!.y).toBeCloseTo(100, 9);
    engine.clearSnapFrom();
    expect(engine.snapFromPoint).toBeNull();
    // From a point on the left side, the perpendicular onto the right side beats the on-line snap.
    engine.pointerAt(screenOf(101, 211), { alt: false, shift: false });
    paint();
    engine.snapClick();
    expect(engine.snapFromPoint).toEqual({ x: 100, y: 211 });
    engine.pointerAt(screenOf(297, 213));
    paint();
    expect(canvases.active.dataset.snap).toBe("perpendicular 300.00 211.00");
    setTool("select");
    expect(engine.snapFromPoint).toBeNull();
  });

  it("a capped index marks the page as partly snappable (review S3); glyph strokes sit on whole pixels at DPR 1 (review S4)", async () => {
    const r = setupRecording();
    await readyAtFit(r.client, r.engine);
    r.client.last("snap.buildIndex").resolve({ ...rect(), truncated: true, opListMs: 1, extractMs: 1, buildMs: 1 });
    await flush();
    expect(state.snapPartial).toBe(true);
    expect(r.canvases.active.dataset.snapIndex).toBe("4 truncated");
    setTool("length");
    r.active.length = 0;
    r.engine.pointerAt(screenOf(102, 103));
    paint();
    // Width 2 at DPR 1: the square's edges on pixel edges (integers), not half pixels.
    const square = r.active.find((o) => o.op === "rect")!.args as number[];
    expect(square.every((v) => Number.isInteger(v))).toBe(true);
  });

  it("a background tab cancels the build in flight", async () => {
    const r = setupRecording();
    await readyAtFit(r.client, r.engine);
    const build = r.client.last("snap.buildIndex");
    r.engine.suspend();
    expect(r.client.cancelled).toContain(build.reqId);
  });

  it("Story 4.3: a calibration pick snaps two points, reports the page and screen distances, draws its line and restores the tool", async () => {
    const { engine, active } = await ready();
    setTool("pan");
    const steps: number[] = [];
    let result: unknown = "pending";
    engine.startCalibrationPick({ step: (n) => steps.push(n), done: (pick) => (result = pick) });
    expect(viewerStore.getState().tool).toBe("calibrate");
    engine.pointerAt(screenOf(101, 101));
    paint();
    engine.snapClick();
    expect(steps).toEqual([1, 2]);
    // The rubber band follows the pointer (a stroke from the first point).
    active.length = 0;
    engine.pointerAt(screenOf(250, 180));
    paint();
    expect(active.some((o) => o.op === "stroke")).toBe(true);
    engine.pointerAt(screenOf(298, 102));
    paint();
    engine.snapClick();
    // Snapped to the rectangle's corners (100, 100) and (300, 100): 200 pt apart, 200 CSS px at this fit.
    expect(result).toMatchObject({ a: { x: 100, y: 100 }, b: { x: 300, y: 100 }, distancePt: 200, dxPt: 200, dyPt: 0 });
    expect((result as { screenPx: number }).screenPx).toBeCloseTo(200, 6);
    expect(viewerStore.getState().tool).toBe("pan");
    // The picked line stays until the dialog is done with it.
    active.length = 0;
    engine.pointerAt(screenOf(50, 50));
    paint();
    engine.clearCalibrationLine();
    expect(active.filter((o) => o.op === "stroke")).toHaveLength(0);
  });

  it("Story 4.3 review R1: a Shift-held second point is placed where the cursor shows it, not at the raw pointer", async () => {
    const { engine, active } = await ready();
    let result: unknown = "pending";
    engine.startCalibrationPick({ step: () => undefined, done: (pick) => (result = pick) });
    engine.pointerAt(screenOf(101, 101));
    paint();
    engine.snapClick();
    // Alt (no snap) and Shift: nearly horizontal is held horizontal; the rubber band ends there too.
    engine.pointerAt(screenOf(180, 110), { alt: true, shift: true });
    paint();
    expect(cursor()!.y).toBeCloseTo(100, 9);
    expect(engine.getSnappedPoint()).toMatchObject({ y: expect.closeTo(100, 9), type: null });
    active.length = 0;
    engine.pointerAt(screenOf(180, 110), { alt: true, shift: true });
    paint();
    engine.snapClick();
    expect(result).toMatchObject({ a: { x: 100, y: 100 } });
    const pick = result as { b: { x: number; y: number }; distancePt: number };
    expect(pick.b.x).toBeCloseTo(180, 6);
    expect(pick.b.y).toBeCloseTo(100, 9);
    expect(pick.distancePt).toBeCloseTo(80, 6);
  });

  it("Story 4.3: Esc, another tool or another page cancels a pick (done with null) and restores the tool", async () => {
    const { engine } = await ready();
    const done: unknown[] = [];
    const listener = { step: () => undefined, done: (pick: unknown) => done.push(pick) };
    engine.startCalibrationPick(listener);
    engine.cancelCalibrationPick();
    expect(done).toEqual([null]);
    expect(viewerStore.getState().tool).toBe("select");
    engine.startCalibrationPick(listener);
    setTool("zoom");
    expect(done).toEqual([null, null]);
    expect(viewerStore.getState().tool).toBe("zoom");
    engine.startCalibrationPick(listener);
    engine.suspend();
    expect(done).toEqual([null, null, null]);
    expect(viewerStore.getState().tool).toBe("zoom");
  });
  it("Story 4.5: Length clicks go to the markup painter; layers 2 and 3 paint through it; Esc cancels, then leaves the tool", async () => {
    const r = await ready();
    const markOps: Op[] = [];
    r.canvases.markups = recordingCanvas(markOps);
    const placed: { x: number; y: number }[] = [];
    const views: LayerView[] = [];
    let drawing = false;
    let pointers: ({ x: number; y: number } | null)[] = [];
    const painter: MarkupPainter = {
      paintStatic: (_c, view) => (views.push(view), placed.length >= 2 ? ["2 m"] : []),
      paintActive: (_c, _view, pointer) => (pointers.push(pointer), drawing ? "live" : null),
      get tracking() {
        return drawing;
      },
      place: (point) => {
        placed.push(point);
        drawing = !drawing;
        return drawing ? "continue" : "done";
      },
      escape: () => {
        const was = drawing;
        drawing = false;
        return was;
      },
      finish: () => "ignored",
      removeLastPoint: () => false,
      lastPoint: null,
      captionAt: () => null,
      dragCaption: () => undefined,
      endCaptionDrag: () => false,
    };
    const off = registerMarkupPainter(painter);
    setTool("length");
    r.engine.pointerAt(screenOf(101, 101));
    paint();
    r.engine.snapClick();
    expect(placed).toEqual([{ x: 100, y: 100 }]); // the snapped point
    expect(r.engine.snapFromPoint).toEqual({ x: 100, y: 100 });
    // While drawing every move repaints layer 3 with the tool point (here Shift-held horizontal).
    pointers = [];
    r.engine.pointerAt(screenOf(180, 110), { alt: true, shift: true });
    paint();
    expect(pointers.at(-1)!.y).toBeCloseTo(100, 9);
    expect(r.canvases.active.dataset.measure).toBe("live");
    r.engine.pointerAt(screenOf(180, 110), { alt: true, shift: false });
    paint();
    r.engine.snapClick();
    expect(placed[1]).toEqual({ x: 180, y: 110 });
    // Done: no "from" point; a markups change paints layer 2 synchronously, no frame needed.
    expect(r.engine.snapFromPoint).toBeNull();
    notifyMarkups({});
    expect(r.canvases.markups.dataset.captions).toBe("2 m");
    expect(r.canvases.markups.dataset.markupCount).toBe("1");
    expect(r.canvases.markups.dataset.paintedAt).toMatch(/^[0-9.]+$/);
    // The layer view: page points to device px (1 CSS px per point at this fit, DPR 1).
    const view = views.at(-1)!;
    expect(view.pageIndex).toBe(0);
    expect(view.devicePerPt).toBeCloseTo(1, 9);
    expect(view.toDevice({ x: 0, y: 0 })).toEqual(screenOf(0, 0));
    // Esc while drawing cancels it (and its "from" point); Esc again leaves the tool; an Esc not
    // meant for the canvas never does.
    r.engine.snapClick();
    expect(drawing).toBe(true);
    r.engine.escapeTool(true);
    expect(drawing).toBe(false);
    expect(r.engine.snapFromPoint).toBeNull();
    expect(viewerStore.getState().tool).toBe("length");
    r.engine.escapeTool(false);
    expect(viewerStore.getState().tool).toBe("length");
    r.engine.escapeTool(true);
    expect(viewerStore.getState().tool).toBe("select");
    // A drawing ended elsewhere (Ctrl+Z) drops the "from" point too.
    setTool("length");
    r.engine.snapClick();
    expect(r.engine.snapFromPoint).not.toBeNull();
    notifyMarkups({ drawingEnded: true });
    expect(r.engine.snapFromPoint).toBeNull();
    off();
    // Without a painter layer 2 is cleared and empty.
    notifyMarkups({});
    expect(r.canvases.markups.dataset.markupCount).toBe("0");
  });

  it("Story 4.6: Polylength clicks pass a double-click tolerance; Enter finishes; the from point follows a removed vertex", async () => {
    const r = await ready();
    const vertices: { x: number; y: number }[] = [];
    const tolerances: number[] = [];
    let finished = 0;
    const painter: MarkupPainter = {
      paintStatic: () => [],
      paintActive: () => (vertices.length > 0 ? "live" : null),
      get tracking() {
        return vertices.length > 0;
      },
      place: (point, at) => (vertices.push(point), tolerances.push(at.tolerance), "continue"),
      finish: () => (vertices.length >= 2 ? (finished++, vertices.splice(0), "done") : "ignored"),
      removeLastPoint: () => vertices.pop() !== undefined,
      get lastPoint() {
        return vertices.at(-1) ?? null;
      },
      escape: () => false,
      captionAt: () => null,
      dragCaption: () => undefined,
      endCaptionDrag: () => false,
    };
    const off = registerMarkupPainter(painter);
    setTool("polylength");
    r.engine.pointerAt(screenOf(101, 101));
    paint();
    r.engine.snapClick();
    expect(r.engine.finishTool()).toBe(false); // one vertex: nothing to finish
    r.engine.pointerAt(screenOf(180, 110), { alt: true, shift: false });
    paint();
    r.engine.snapClick();
    // 3 CSS px in user units (1 CSS px per point at this fit).
    expect(tolerances[0]).toBeCloseTo(3, 6);
    expect(r.engine.snapFromPoint).toEqual({ x: 180, y: 110 });
    // Backspace: the vertex goes, and Shift's steps go from the one before.
    expect(r.engine.removeToolPoint()).toBe(true);
    notifyMarkups({});
    expect(r.engine.snapFromPoint).toEqual({ x: 100, y: 100 });
    r.engine.snapClick();
    expect(r.engine.finishTool()).toBe(true);
    expect(finished).toBe(1);
    expect(r.engine.snapFromPoint).toBeNull();
    // Story 4.8: Count places the raw point (no snapping), though it is not a snapping tool.
    setTool("count");
    r.engine.pointerAt(screenOf(101, 101));
    paint();
    r.engine.snapClick();
    expect(vertices.at(-1)!.x).toBeCloseTo(101, 6);
    expect(vertices.at(-1)!.y).toBeCloseTo(101, 6);
    off();
    setTool("select");
  });

  it("Story 4.6: a caption drag hits in device px and moves by the pointer's change in user space", async () => {
    const r = await ready();
    const hits: { x: number; y: number }[] = [];
    const deltas: { x: number; y: number }[] = [];
    const ends: boolean[] = [];
    const painter: MarkupPainter = {
      paintStatic: () => [],
      paintActive: () => null,
      tracking: false,
      place: () => "ignored",
      finish: () => "ignored",
      removeLastPoint: () => false,
      lastPoint: null,
      escape: () => false,
      captionAt: (view, at) => (hits.push(at), view.pageIndex === 0 && at.x < 150 ? "m1" : null),
      dragCaption: (id, _documentId, delta) => void (id === "m1" && deltas.push(delta)),
      endCaptionDrag: (commit) => (ends.push(commit), commit),
    };
    const off = registerMarkupPainter(painter);
    expect(r.engine.startCaptionDrag(screenOf(200, 100))).toBe(false); // no caption there
    expect(r.engine.startCaptionDrag(screenOf(100, 100))).toBe(true);
    expect(hits.at(-1)).toEqual(screenOf(100, 100)); // DPR 1: device px = CSS px
    expect(deltas.at(-1)).toEqual({ x: 0, y: 0 });
    // Review R1: moves are previewed once a frame, the latest one.
    r.engine.moveCaptionDrag(screenOf(120, 95));
    r.engine.moveCaptionDrag(screenOf(130, 90));
    expect(deltas).toHaveLength(1);
    paint();
    expect(deltas).toHaveLength(2);
    expect(deltas.at(-1)!.x).toBeCloseTo(30, 9);
    expect(deltas.at(-1)!.y).toBeCloseTo(-10, 9);
    r.engine.endCaptionDrag(false);
    expect(ends).toEqual([false]);
    // Released before its frame: the last move is kept.
    r.engine.startCaptionDrag(screenOf(100, 100));
    r.engine.moveCaptionDrag(screenOf(110, 100));
    r.engine.endCaptionDrag(true);
    expect(deltas.at(-1)!.x).toBeCloseTo(10, 9);
    expect(ends).toEqual([false, true]);
    paint();
    expect(deltas.at(-1)!.x).toBeCloseTo(10, 9);
    r.engine.endCaptionDrag(true); // no drag: nothing ends
    expect(ends).toEqual([false, true]);
    off();
  });
});

describe("printed scales (Story 4.2)", () => {
  const RESULT = { scales: [{ ratio: 100, sheet: "A1", effective: 100, imperial: false, text: "1:100 @ A1", count: 1, quads: [], conflict: false, readings: [{ ratio: 100, sheet: "A1", effective: 100, text: "1:100 @ A1" }] }], pageSheet: null };
  beforeEach(() => clearScaleCache());

  it("asks the worker for the shown page once it settles, publishes it, and serves the next tab of the same document from memory", async () => {
    const { client, engine } = setup();
    await readyAtFit(client, engine);
    const call = client.last("scale.detect");
    expect(call.payload).toEqual({ page: 1 });
    call.resolve(RESULT);
    await flush();
    expect(state.pageScales).toEqual({ 0: RESULT });
    engine.requestScales(0);
    expect(client.all("scale.detect")).toHaveLength(1);
    const other = setup();
    await readyAtFit(other.client, other.engine);
    expect(other.client.all("scale.detect")).toHaveLength(0);
    expect(state.pageScales).toEqual({ 0: RESULT });
  });

  it("a new document starts without scales and cancels the detection in flight", async () => {
    const { client, engine } = setup();
    await readyAtFit(client, engine);
    const call = client.last("scale.detect");
    void engine.open(file("b.pdf"));
    await flush();
    expect(client.cancelled).toContain(call.reqId);
    call.resolve(RESULT);
    await flush();
    expect(state.pageScales ?? {}).toEqual({});
  });

  it("review D8: a failed page is not asked again for this document (shown as none, not cached across documents); a cancelled one is", async () => {
    const { client, engine } = setup();
    await readyAtFit(client, engine);
    client.last("scale.detect").reject(new WorkerRequestError("render-failed", { name: "Error", message: "x" }));
    await flush();
    expect(state.pageScales).toEqual({ 0: { scales: [], pageSheet: null } });
    engine.requestScales(0);
    expect(client.all("scale.detect")).toHaveLength(1);
    const other = setup();
    await readyAtFit(other.client, other.engine);
    other.client.last("scale.detect").reject(new WorkerRequestError("cancelled", { name: "Error", message: "c" }));
    await flush();
    expect(state.pageScales).toEqual({});
    other.engine.requestScales(0);
    expect(other.client.all("scale.detect")).toHaveLength(2);
  });
});

