// Fill lab (founder 2026-12-11): Dynamic fill on a page of its own, to try ways of finding a
// room quickly and move what works into the app. It runs the app's own code: core/snap/extract
// (the page's lines and their styles) and core/fill (grid, spread, outline, outline onto walls).
// What is only here (to try): picking walls automatically, and closing door gaps two ways.
//
// Build: node spikes/fill-lab/build.mjs  →  spikes/fill-lab/out/fill-lab.html (open it in Chrome).

import * as pdfjs from "pdfjs-dist/build/pdf.mjs";

import { extractSegments, type Segments } from "@/core/snap/extract";
import { burnSegment, burnSegments, cellAt, createGrid, type FillGrid, type Window } from "@/core/fill/grid";
import { FillSpread } from "@/core/fill/spread";
import { fillRings } from "@/core/fill/polygon";
import { ringArea, squareRing, type LineSource } from "@/core/fill/square";

type Point = { x: number; y: number };
type StyleStat = { index: number; key: string; color: string; width: number; filled: boolean; count: number; length: number };
type Viewport = {
  width: number;
  height: number;
  transform: number[];
  convertToPdfPoint(x: number, y: number): number[];
  convertToViewportPoint(x: number, y: number): number[];
};

declare global {
  interface Window {
    __PDF_WORKER__: string;
  }
}

pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([window.__PDF_WORKER__], { type: "text/javascript" }));

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const scroller = $<HTMLDivElement>("scroller");
const stage = $<HTMLDivElement>("stage");
const pageCanvas = $<HTMLCanvasElement>("page");
const overlay = $<HTMLCanvasElement>("overlay");
const info = $<HTMLDivElement>("info");
const styleList = $<HTMLDivElement>("styles");
const status = $<HTMLDivElement>("status");

// ---------------------------------------------------------------- state

let doc: { numPages: number; getPage(n: number): Promise<PdfPage> } | null = null;
type PdfPage = {
  view: number[];
  getViewport(o: { scale: number }): Viewport;
  getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[] }>;
  render(o: { canvas: HTMLCanvasElement; viewport: Viewport; transform?: number[] }): { promise: Promise<void> };
};
let page: PdfPage | null = null;
let pageNo = 1;
let fileName = "";
let zoom = 100; // %, 100 = actual size (the app's convention)
let vp: Viewport | null = null;
let segs: Segments | null = null;
let stats: StyleStat[] = [];
/** Wall style indices; empty: every line is a wall (the app's default). */
const walls = new Set<number>();

type Fill = {
  grid: FillGrid;
  spread: FillSpread;
  /** Cells closing (raster) made walls. */
  closed: Uint8Array | null;
  bridges: number[];
  outline: Point[] | null;
  traced: Point[] | null;
  times: Record<string, number>;
};
let fill: Fill | null = null;

const opt = () => ({
  window: ($<HTMLSelectElement>("win").value as "view" | "page"),
  cellPx: Number($<HTMLInputElement>("cell").value) || 1,
  snap: $<HTMLInputElement>("snap").checked,
  tol: Number($<HTMLInputElement>("tol").value) || 1.5,
  gapMode: $<HTMLSelectElement>("gapmode").value as "off" | "ends" | "close",
  gapMm: Number($<HTMLInputElement>("gap").value) || 0,
  ratio: Number($<HTMLInputElement>("ratio").value) || 0,
  showLines: $<HTMLInputElement>("showlines").checked,
  showCells: $<HTMLInputElement>("showcells").checked,
});

const cssPerPt = () => ((zoom / 100) * 96) / 72;
/** Paper mm → user units (points) at the drawing's scale (1:ratio); gaps are given in real mm. */
const realMmToPt = (mm: number, ratio: number) => (ratio > 0 ? ((mm / ratio) * 72) / 25.4 : (mm * 72) / 25.4);

// ---------------------------------------------------------------- loading

async function openFile(file: File): Promise<void> {
  fileName = file.name;
  const data = new Uint8Array(await file.arrayBuffer());
  doc = (await pdfjs.getDocument({ data }).promise) as unknown as typeof doc;
  pageNo = 1;
  await loadPage();
}

async function loadPage(): Promise<void> {
  if (!doc) return;
  $<HTMLInputElement>("pageno").value = String(pageNo);
  $("pagecount").textContent = `/ ${doc.numPages}`;
  page = await doc.getPage(pageNo);
  fill = null;
  walls.clear();
  setStatus("Reading the page's lines…");
  const t = performance.now();
  const ol = await page.getOperatorList();
  segs = extractSegments(ol.fnArray, ol.argsArray, pdfjs.OPS as never, { bounds: page.view as [number, number, number, number] });
  stats = styleStats(segs);
  setStatus(`${fileName} p${pageNo}: ${segs.count.toLocaleString()} lines, ${stats.length} styles (read in ${(performance.now() - t).toFixed(0)} ms). Click inside a room.`);
  showStyles();
  await render(true);
}

// ---------------------------------------------------------------- styles (walls)

function styleStats(s: Segments): StyleStat[] {
  const keys = s.styleKeys ?? [];
  const out: StyleStat[] = keys.map((key, index) => {
    const filled = key.startsWith("fill ");
    const m = /^#([0-9a-f]{6})\/([\d.]+)$/i.exec(key);
    return { index, key, filled, color: filled ? key.slice(5) : m ? `#${m[1]}` : "#000000", width: m ? Number(m[2]) : 0, count: 0, length: 0 };
  });
  for (let i = 0; i < s.count; i++) {
    const st = out[s.styles?.[i] ?? 0];
    if (!st) continue;
    st.count++;
    st.length += Math.hypot(s.coords[4 * i + 2] - s.coords[4 * i], s.coords[4 * i + 3] - s.coords[4 * i + 1]);
  }
  return out.sort((a, b) => b.length - a.length);
}

/** Auto walls, two ways to try: the thickest lines drawn a fair amount, or the longest straight runs. */
function autoWalls(mode: "thick" | "long"): void {
  if (!segs) return;
  walls.clear();
  const stroked = stats.filter((s) => !s.filled);
  const total = stroked.reduce((a, s) => a + s.length, 0);
  if (mode === "thick") {
    const fair = stroked.filter((s) => s.length >= 0.02 * total);
    const maxW = Math.max(0, ...fair.map((s) => s.width));
    for (const s of fair) if (s.width >= 0.75 * maxW) walls.add(s.index);
  } else {
    // Length in segments at least 1 % of the page's width (walls are long; hatching, text and symbols are short).
    const minLen = 0.01 * Math.max(page!.view[2] - page!.view[0], page!.view[3] - page!.view[1]);
    const longBy = new Map<number, number>();
    for (let i = 0; i < segs.count; i++) {
      const st = segs.styles?.[i] ?? 0;
      if (stats.find((s) => s.index === st)?.filled) continue;
      const len = Math.hypot(segs.coords[4 * i + 2] - segs.coords[4 * i], segs.coords[4 * i + 3] - segs.coords[4 * i + 1]);
      if (len >= minLen) longBy.set(st, (longBy.get(st) ?? 0) + len);
    }
    const best = Math.max(0, ...longBy.values());
    for (const [st, len] of longBy) if (len >= 0.5 * best) walls.add(st);
  }
  showStyles();
  refill();
}

function showStyles(): void {
  const total = stats.reduce((a, s) => a + s.length, 0) || 1;
  styleList.innerHTML = stats
    .map(
      (s) => `<label class="style${walls.has(s.index) ? " on" : ""}" title="${s.key}">
        <input type="checkbox" data-style="${s.index}" ${walls.has(s.index) ? "checked" : ""}>
        <span class="sw" style="background:${s.color};height:${Math.max(2, Math.min(8, s.width * 6))}px${s.filled ? ";outline:1px dashed #888" : ""}"></span>
        <span class="k">${s.filled ? "fill" : `${s.width}pt`}</span>
        <span class="n">${s.count.toLocaleString()} · ${((100 * s.length) / total).toFixed(1)}%</span>
      </label>`,
    )
    .join("");
  $("wallnote").textContent = walls.size === 0 ? "No walls picked: every line stops the fill (the app's default)." : `${walls.size} style${walls.size === 1 ? "" : "s"} are walls; other lines are ignored.`;
}

styleList.addEventListener("change", (e) => {
  const t = e.target as HTMLInputElement;
  const i = Number(t.dataset.style);
  if (t.checked) walls.add(i);
  else walls.delete(i);
  showStyles();
  refill();
});

/** Alt+click: the style of the line under the pointer goes in or out of the walls (as in the app). */
function pickStyle(p: Point): void {
  if (!segs) return;
  const reach = 6 / cssPerPt();
  let best = -1;
  let bestD = reach;
  for (let i = 0; i < segs.count; i++) {
    const d = distToSeg(p, segs.coords[4 * i], segs.coords[4 * i + 1], segs.coords[4 * i + 2], segs.coords[4 * i + 3]);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  if (best < 0) {
    walls.clear();
    setStatus("No line there: every line stops the fill again.");
  } else {
    const st = segs.styles?.[best] ?? 0;
    if (walls.has(st)) walls.delete(st);
    else walls.add(st);
    setStatus(`Style ${segs.styleKeys?.[st]} ${walls.has(st) ? "is now a wall" : "is no longer a wall"}.`);
  }
  showStyles();
  refill();
}

function distToSeg(p: Point, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / l2)) : 0;
  return Math.hypot(p.x - (ax + t * dx), p.y - (ay + t * dy));
}

// ---------------------------------------------------------------- gap closing (to try)

/**
 * Bridges door gaps by joining line ends: an end that touches no other wall line is "loose";
 * two loose ends nearest each other within `gap` are joined by a bridge line.
 */
function bridgeEnds(s: Segments, keep: ((i: number) => boolean) | undefined, gap: number, touch: number, win: Window): number[] {
  const H = Math.max(gap, touch * 4);
  const key = (x: number, y: number) => `${Math.floor(x / H)},${Math.floor(y / H)}`;
  const segCells = new Map<string, number[]>();
  const ids: number[] = [];
  for (let i = 0; i < s.count; i++) {
    if (keep && !keep(i)) continue;
    const [ax, ay, bx, by] = [s.coords[4 * i], s.coords[4 * i + 1], s.coords[4 * i + 2], s.coords[4 * i + 3]];
    if (Math.max(ax, bx) < win.x0 - H || Math.min(ax, bx) > win.x1 + H || Math.max(ay, by) < win.y0 - H || Math.min(ay, by) > win.y1 + H) continue;
    ids.push(i);
    for (let gx = Math.floor(Math.min(ax, bx) / H); gx <= Math.floor(Math.max(ax, bx) / H); gx++)
      for (let gy = Math.floor(Math.min(ay, by) / H); gy <= Math.floor(Math.max(ay, by) / H); gy++) {
        const k = `${gx},${gy}`;
        let list = segCells.get(k);
        if (!list) segCells.set(k, (list = []));
        list.push(i);
      }
  }
  const loose: { x: number; y: number; seg: number }[] = [];
  for (const i of ids) {
    for (const end of [0, 1]) {
      const x = s.coords[4 * i + 2 * end];
      const y = s.coords[4 * i + 2 * end + 1];
      const near = segCells.get(key(x, y)) ?? [];
      let touched = false;
      for (const j of near) {
        if (j === i) continue;
        if (distToSeg({ x, y }, s.coords[4 * j], s.coords[4 * j + 1], s.coords[4 * j + 2], s.coords[4 * j + 3]) <= touch) {
          touched = true;
          break;
        }
      }
      if (!touched) loose.push({ x, y, seg: i });
    }
  }
  const endCells = new Map<string, number[]>();
  loose.forEach((e, n) => {
    const k = key(e.x, e.y);
    let list = endCells.get(k);
    if (!list) endCells.set(k, (list = []));
    list.push(n);
  });
  const nearest = loose.map((e) => {
    let best = -1;
    let bestD = gap;
    const cx = Math.floor(e.x / H);
    const cy = Math.floor(e.y / H);
    for (let gx = cx - 1; gx <= cx + 1; gx++)
      for (let gy = cy - 1; gy <= cy + 1; gy++)
        for (const n of endCells.get(`${gx},${gy}`) ?? []) {
          const f = loose[n];
          if (f.seg === e.seg) continue;
          const d = Math.hypot(f.x - e.x, f.y - e.y);
          if (d > touch && d <= bestD) {
            bestD = d;
            best = n;
          }
        }
    return best;
  });
  const out: number[] = [];
  nearest.forEach((n, m) => {
    if (n > m && nearest[n] === m) out.push(loose[m].x, loose[m].y, loose[n].x, loose[n].y);
  });
  return out;
}

/** Chamfer distance (3-4) from the cells where `from` is 1. */
function distance(from: Uint8Array, w: number, h: number): Uint16Array {
  const FAR = 65000;
  const d = new Uint16Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = from[i] ? 0 : FAR;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let v = d[i];
      if (x > 0) v = Math.min(v, d[i - 1] + 3);
      if (y > 0) {
        v = Math.min(v, d[i - w] + 3);
        if (x > 0) v = Math.min(v, d[i - w - 1] + 4);
        if (x < w - 1) v = Math.min(v, d[i - w + 1] + 4);
      }
      d[i] = v;
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      let v = d[i];
      if (x < w - 1) v = Math.min(v, d[i + 1] + 3);
      if (y < h - 1) {
        v = Math.min(v, d[i + w] + 3);
        if (x < w - 1) v = Math.min(v, d[i + w + 1] + 4);
        if (x > 0) v = Math.min(v, d[i + w - 1] + 4);
      }
      d[i] = v;
    }
  return d;
}

/** Closes gaps up to about 2r cells in the walls (dilate by r, then erode by r); returns the cells it added. */
function closeRaster(grid: FillGrid, r: number): Uint8Array {
  const { w, h, walls: wl } = grid;
  const R = 3 * r;
  const d1 = distance(wl, w, h);
  const outside = new Uint8Array(w * h);
  for (let i = 0; i < outside.length; i++) outside[i] = d1[i] > R ? 1 : 0;
  const d2 = distance(outside, w, h);
  const added = new Uint8Array(w * h);
  for (let i = 0; i < wl.length; i++) {
    if (!wl[i] && d2[i] > R) {
      wl[i] = 1;
      added[i] = 1;
    }
  }
  return added;
}

// ---------------------------------------------------------------- the fill

function viewWindow(): Window {
  const v = vp!;
  const left = scroller.scrollLeft - stage.offsetLeft;
  const top = scroller.scrollTop - stage.offsetTop;
  const right = left + scroller.clientWidth;
  const bottom = top + scroller.clientHeight;
  const corners = [
    [left, top],
    [right, top],
    [left, bottom],
    [right, bottom],
  ].map(([x, y]) => v.convertToPdfPoint(Math.max(0, Math.min(v.width, x)), Math.max(0, Math.min(v.height, y))));
  return {
    x0: Math.min(...corners.map((c) => c[0])),
    y0: Math.min(...corners.map((c) => c[1])),
    x1: Math.max(...corners.map((c) => c[0])),
    y1: Math.max(...corners.map((c) => c[1])),
  };
}

function wallKeep(): ((i: number) => boolean) | undefined {
  if (walls.size === 0 || !segs?.styles) return undefined;
  const styles = segs.styles;
  return (i) => walls.has(styles[i]);
}

let lastClick: Point | null = null;

function startFill(p: Point, add: boolean): void {
  if (!segs || !page) return;
  const o = opt();
  const times: Record<string, number> = {};
  let t = performance.now();
  const lap = (name: string) => {
    const n = performance.now();
    times[name] = n - t;
    t = n;
  };
  if (!add || !fill || fill.spread.leaked) {
    const win = o.window === "view" ? viewWindow() : { x0: page.view[0], y0: page.view[1], x1: page.view[2], y1: page.view[3] };
    const grid = createGrid(win, o.cellPx / cssPerPt());
    const keep = wallKeep();
    let mask: Uint8Array | undefined;
    if (keep && segs.styleKeys) {
      mask = new Uint8Array(segs.styleKeys.length);
      for (const st of walls) mask[st] = 1;
    }
    burnSegments(grid, segs.coords, segs.count, mask && segs.styles ? { styles: segs.styles, mask } : undefined);
    lap("walls");
    let bridges: number[] = [];
    let closed: Uint8Array | null = null;
    if (o.gapMode === "ends" && o.gapMm > 0) {
      bridges = bridgeEnds(segs, keep, realMmToPt(o.gapMm, o.ratio), grid.cell * 0.75, win);
      for (let i = 0; i < bridges.length; i += 4) burnSegment(grid, bridges[i], bridges[i + 1], bridges[i + 2], bridges[i + 3]);
      lap("gaps");
    } else if (o.gapMode === "close" && o.gapMm > 0) {
      closed = closeRaster(grid, Math.max(1, Math.round(realMmToPt(o.gapMm, o.ratio) / 2 / grid.cell)));
      lap("gaps");
    }
    fill = { grid, spread: new FillSpread(grid), closed, bridges, outline: null, traced: null, times };
  }
  const f = fill;
  const c = cellAt(f.grid, p);
  if (!c) return setStatus("Outside the fill's window.");
  if (f.grid.walls[c.y * f.grid.w + c.x]) setStatus("That point is on a wall line: click a little inside the room.");
  f.spread.beginStroke("grow");
  f.spread.seed(c.x, c.y);
  f.spread.spreadAll();
  f.spread.endStroke();
  lap("spread");
  f.traced = null;
  f.outline = null;
  if (!f.spread.leaked && f.spread.count > 0) {
    const rings = fillRings(f.grid, f.spread.filled, f.spread.erased);
    lap("outline");
    if (rings) {
      f.traced = rings.outer;
      const keep = wallKeep();
      const lines: LineSource[] = [{ coords: segs.coords, count: segs.count, ...(keep ? { keep } : {}) }, { coords: f.bridges, count: f.bridges.length / 4 }];
      f.outline = o.snap ? squareRing(rings.outer, lines, o.tol * f.grid.cell) : rings.outer;
      lap("snap");
    }
  }
  f.times = { ...f.times, ...times };
  lastClick = p;
  draw();
  report();
}

function refill(): void {
  fill = null;
  if (lastClick) startFill(lastClick, false);
  else draw();
}

function report(): void {
  const f = fill;
  if (!f) {
    info.innerHTML = "";
    return;
  }
  const o = opt();
  const g = f.grid;
  const ring = f.outline;
  const area = ring ? Math.abs(ringArea(ring)) : 0;
  let perim = 0;
  if (ring) for (let i = 0; i < ring.length; i++) perim += Math.hypot(ring[(i + 1) % ring.length].x - ring[i].x, ring[(i + 1) % ring.length].y - ring[i].y);
  const mPerPt = o.ratio > 0 ? (25.4 / 72) * o.ratio / 1000 : 0;
  const rows: [string, string][] = [
    ["Result", f.spread.leaked ? `<b class="bad">LEAKED</b> (reached the window edge)` : ring ? `<b class="good">room</b>, ${ring.length} corners` : "nothing filled"],
    ["Area", ring ? (mPerPt ? `${(area * mPerPt * mPerPt).toFixed(2)} m²` : `${area.toFixed(0)} pt² (set the scale for m²)`) : "–"],
    ["Perimeter", ring ? (mPerPt ? `${(perim * mPerPt).toFixed(2)} m` : `${perim.toFixed(0)} pt`) : "–"],
    ["Traced corners", f.traced ? String(f.traced.length) : "–"],
    ["Grid", `${g.w} × ${g.h} (${((g.w * g.h) / 1e6).toFixed(2)} M cells), cell ${g.cell.toFixed(3)} pt`],
    ["Filled cells", f.spread.count.toLocaleString()],
    ["Gap bridges", f.bridges.length ? String(f.bridges.length / 4) : f.closed ? `${f.closed.reduce((a, v) => a + v, 0).toLocaleString()} cells closed` : "–"],
    ["Time", Object.entries(f.times).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(", ") + " ms"],
  ];
  info.innerHTML = rows.map(([k, v]) => `<div class="row"><span>${k}</span><span>${v}</span></div>`).join("");
}

// ---------------------------------------------------------------- drawing

async function render(fit = false): Promise<void> {
  if (!page) return;
  if (fit) {
    const w = page.view[2] - page.view[0];
    const h = page.view[3] - page.view[1];
    zoom = Math.max(10, Math.floor(Math.min((scroller.clientWidth - 24) / w, (scroller.clientHeight - 24) / h) * (72 / 96) * 100));
  }
  // Keep the canvas within what a browser can hold.
  const dpr = window.devicePixelRatio || 1;
  const longest = Math.max(page.view[2] - page.view[0], page.view[3] - page.view[1]);
  const maxZoom = Math.floor(((14000 / dpr / longest) * (72 / 96)) * 100);
  zoom = Math.min(zoom, maxZoom);
  $("zoomv").textContent = `${zoom}%`;
  vp = page.getViewport({ scale: cssPerPt() });
  for (const c of [pageCanvas, overlay]) {
    c.width = Math.round(vp.width * dpr);
    c.height = Math.round(vp.height * dpr);
    c.style.width = `${vp.width}px`;
    c.style.height = `${vp.height}px`;
  }
  stage.style.width = `${vp.width}px`;
  stage.style.height = `${vp.height}px`;
  await page.render({ canvas: pageCanvas, viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined }).promise;
  draw();
}

function draw(): void {
  const c = overlay.getContext("2d")!;
  const dpr = window.devicePixelRatio || 1;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, overlay.width, overlay.height);
  if (!vp || !segs) return;
  const [a, b, cc, d, e, f0] = vp.transform;
  const toCss = (x: number, y: number) => [a * x + cc * y + e, b * x + d * y + f0];
  const o = opt();
  if (o.showLines) {
    const keep = wallKeep();
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.lineWidth = 1;
    for (const wall of [false, true]) {
      c.strokeStyle = wall ? "rgba(0, 90, 255, 0.9)" : "rgba(120, 120, 120, 0.35)";
      c.beginPath();
      for (let i = 0; i < segs.count; i++) {
        const isWall = keep ? keep(i) : true;
        if (isWall !== wall) continue;
        const [x1, y1] = toCss(segs.coords[4 * i], segs.coords[4 * i + 1]);
        const [x2, y2] = toCss(segs.coords[4 * i + 2], segs.coords[4 * i + 3]);
        c.moveTo(x1, y1);
        c.lineTo(x2, y2);
      }
      c.stroke();
    }
  }
  const f = fill;
  if (!f) return;
  const g = f.grid;
  if (o.showCells) {
    const img = new ImageData(g.w, g.h);
    const leaked = f.spread.leaked;
    for (let i = 0; i < g.w * g.h; i++) {
      const p = i * 4;
      if (f.spread.filled[i]) {
        img.data[p] = 255;
        img.data[p + 1] = leaked ? 140 : 0;
        img.data[p + 2] = 0;
        img.data[p + 3] = leaked ? 110 : 80;
      } else if (f.closed?.[i]) {
        img.data[p] = 220;
        img.data[p + 1] = 0;
        img.data[p + 2] = 220;
        img.data[p + 3] = 200;
      }
    }
    const tmp = document.createElement("canvas");
    tmp.width = g.w;
    tmp.height = g.h;
    tmp.getContext("2d")!.putImageData(img, 0, 0);
    c.save();
    c.imageSmoothingEnabled = false;
    c.setTransform(dpr * a * g.cell, dpr * b * g.cell, dpr * cc * g.cell, dpr * d * g.cell, dpr * (a * g.x0 + cc * g.y0 + e), dpr * (b * g.x0 + d * g.y0 + f0));
    c.drawImage(tmp, 0, 0);
    c.restore();
  }
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  // The fill's window.
  const corners = [toCss(g.x0, g.y0), toCss(g.x0 + g.w * g.cell, g.y0), toCss(g.x0 + g.w * g.cell, g.y0 + g.h * g.cell), toCss(g.x0, g.y0 + g.h * g.cell)];
  c.strokeStyle = "rgba(0,0,0,0.5)";
  c.setLineDash([6, 4]);
  c.lineWidth = 1;
  c.beginPath();
  corners.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
  c.stroke();
  c.setLineDash([]);
  if (f.bridges.length) {
    c.strokeStyle = "rgb(220, 0, 220)";
    c.lineWidth = 2;
    c.beginPath();
    for (let i = 0; i < f.bridges.length; i += 4) {
      const [x1, y1] = toCss(f.bridges[i], f.bridges[i + 1]);
      const [x2, y2] = toCss(f.bridges[i + 2], f.bridges[i + 3]);
      c.moveTo(x1, y1);
      c.lineTo(x2, y2);
    }
    c.stroke();
  }
  if (f.outline) {
    c.strokeStyle = "rgb(0, 70, 255)";
    c.fillStyle = "rgb(0, 70, 255)";
    c.lineWidth = 2;
    c.beginPath();
    f.outline.forEach((p, i) => {
      const [x, y] = toCss(p.x, p.y);
      if (i) c.lineTo(x, y);
      else c.moveTo(x, y);
    });
    c.closePath();
    c.stroke();
    for (const p of f.outline) {
      const [x, y] = toCss(p.x, p.y);
      c.fillRect(x - 3, y - 3, 6, 6);
    }
  }
}

function setStatus(text: string): void {
  status.textContent = text;
}

// ---------------------------------------------------------------- input

let drag: { x: number; y: number; sl: number; st: number; moved: boolean } | null = null;

overlay.addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  overlay.setPointerCapture(e.pointerId);
  drag = { x: e.clientX, y: e.clientY, sl: scroller.scrollLeft, st: scroller.scrollTop, moved: false };
});
overlay.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < 4) return;
  drag.moved = true;
  scroller.scrollLeft = drag.sl - dx;
  scroller.scrollTop = drag.st - dy;
});
overlay.addEventListener("pointerup", (e) => {
  const d = drag;
  drag = null;
  if (!d || d.moved || !vp) return;
  const r = overlay.getBoundingClientRect();
  const [x, y] = vp.convertToPdfPoint(e.clientX - r.left, e.clientY - r.top);
  const p = { x, y };
  if (e.altKey) pickStyle(p);
  else startFill(p, e.shiftKey);
});

async function zoomBy(factor: number): Promise<void> {
  if (!vp) return;
  const cx = (scroller.scrollLeft + scroller.clientWidth / 2) / vp.width;
  const cy = (scroller.scrollTop + scroller.clientHeight / 2) / vp.height;
  zoom = Math.max(10, Math.round(zoom * factor));
  fill = null;
  lastClick = null;
  report();
  await render();
  scroller.scrollLeft = cx * vp.width - scroller.clientWidth / 2;
  scroller.scrollTop = cy * vp.height - scroller.clientHeight / 2;
}

$("zoomin").addEventListener("click", () => zoomBy(1.25));
$("zoomout").addEventListener("click", () => zoomBy(0.8));
$("fit").addEventListener("click", () => render(true));
scroller.addEventListener(
  "wheel",
  (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    void zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15);
  },
  { passive: false },
);
$<HTMLInputElement>("file").addEventListener("change", (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (f) void openFile(f);
});
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => {
  e.preventDefault();
  const f = e.dataTransfer?.files?.[0];
  if (f) void openFile(f);
});
$<HTMLInputElement>("pageno").addEventListener("change", (e) => {
  const n = Number((e.target as HTMLInputElement).value);
  if (doc && n >= 1 && n <= doc.numPages) {
    pageNo = n;
    void loadPage();
  }
});
$("allwalls").addEventListener("click", () => {
  walls.clear();
  showStyles();
  refill();
});
$("autothick").addEventListener("click", () => autoWalls("thick"));
$("autolong").addEventListener("click", () => autoWalls("long"));
for (const id of ["win", "cell", "snap", "tol", "gapmode", "gap", "ratio"]) $(id).addEventListener("change", refill);
for (const id of ["showlines", "showcells"]) $(id).addEventListener("change", draw);
$("gap").addEventListener("input", () => ($("gapv").textContent = `${$<HTMLInputElement>("gap").value} mm`));
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    fill = null;
    lastClick = null;
    report();
    draw();
  } else if (e.key === "+" || e.key === "=") void zoomBy(1.25);
  else if (e.key === "-") void zoomBy(0.8);
});
setStatus("Open a PDF (or drop one here).");
