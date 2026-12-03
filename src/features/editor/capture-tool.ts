// Capture (founder 2026-11-24, as Revu's Capture): a box dragged with the
// Capture tool takes the sheet's own lines, fills and text there as markups
// (core/capture/capture.ts): transparent behind, in the drawing's colours and
// widths, one group. They go to the app's clipboard (Ctrl+V pastes them, on
// any drawing; Properties recolours them; right-click → Add to Tool Chest)
// and to the system clipboard as a PNG with a transparent background, for
// other programs. A box with no lines or text (a scan) is captured as an
// image of that part of the sheet instead.

import { toast } from "@/components/ui/toast-store";
import { pageIdOf } from "@/core/calibration/calibration";
import { captureMarkups, MAX_CAPTURE_MARKUPS, type Point } from "@/core/capture/capture";
import { uuidv7 } from "@/core/ids/uuid";
import { IMAGE_MAX_SIDE_PX } from "@/core/markup/image";
import { DEFAULT_MARKUP_STYLE, IMAGE_SRC_PATTERN, MAX_SAVED_MARKUP_LENGTH, type Markup } from "@/core/schema/markup";
import { setCaptureSink, setTool, type CaptureData, type LayerView } from "@/features/viewer";

import { paintMarkupsPreview } from "./measure-tool";
import { setClipboardMarkups } from "./select-tool";

export const CAPTURE_EMPTY = "Nothing to capture here";
/** The PNG for other programs: this many px per point at most (about 288 dpi), its longer side at most MAX_PNG_SIDE. */
const PNG_PX_PER_PT = 4;
const MAX_PNG_SIDE = 4096;

export type CaptureOutcome = { markups: Markup[]; kind: "vector" | "image"; truncated: boolean } | null;

/** The capture's markups: the vector content, else the sheet's pixels as an image markup; null when there is neither. */
export function captureOutcome(data: CaptureData, now = new Date().toISOString(), uuid: () => string = uuidv7): CaptureOutcome {
  const pageId = pageIdOf(data.documentId, data.pageIndex);
  const markups = captureMarkups({ paths: data.paths, texts: data.texts, pageId, style: DEFAULT_MARKUP_STYLE, now, uuid });
  if (markups.length > 0) return { markups, kind: "vector", truncated: data.truncated || markups.length >= MAX_CAPTURE_MARKUPS };
  const src = data.raster ? pngDataUrl(data.raster) : null;
  if (!src) return null;
  const image = { id: uuid(), pageId, createdAt: now, subject: "Capture", style: DEFAULT_MARKUP_STYLE, type: "image", points: data.corners, src } as Markup;
  return { markups: [image], kind: "image", truncated: false };
}

/**
 * `canvas` as a PNG data URL, scaled down to IMAGE_MAX_SIDE_PX and further until it is small
 * enough to be saved (MAX_SAVED_MARKUP_LENGTH); null when unreadable.
 */
function pngDataUrl(canvas: HTMLCanvasElement): string | null {
  let k = Math.min(1, IMAGE_MAX_SIDE_PX / Math.max(canvas.width, canvas.height));
  for (let tries = 0; tries < 6; tries++) {
    let source = canvas;
    if (k < 1) {
      source = document.createElement("canvas");
      source.width = Math.max(1, Math.round(canvas.width * k));
      source.height = Math.max(1, Math.round(canvas.height * k));
      source.getContext("2d")?.drawImage(canvas, 0, 0, source.width, source.height);
    }
    let src: string;
    try {
      src = source.toDataURL("image/png");
    } catch {
      return null;
    }
    if (!IMAGE_SRC_PATTERN.test(src)) return null;
    if (src.length <= MAX_SAVED_MARKUP_LENGTH) return src;
    // A PNG's size goes with its area: aim a little under the limit.
    k *= Math.sqrt(MAX_SAVED_MARKUP_LENGTH / src.length) * 0.9;
  }
  return null;
}

/** The capture drawn upright as it was on screen, on a transparent background, as a PNG. */
export function capturePng(outcome: NonNullable<CaptureOutcome>, corners: readonly [Point, Point, Point, Point]): Promise<Blob> {
  const [tl, tr, , bl] = corners;
  const across = Math.hypot(tr.x - tl.x, tr.y - tl.y);
  const down = Math.hypot(bl.x - tl.x, bl.y - tl.y);
  if (!(across > 0 && down > 0)) return Promise.reject(new Error("empty"));
  const k = Math.min(PNG_PX_PER_PT, MAX_PNG_SIDE / Math.max(across, down));
  const r = { x: (tr.x - tl.x) / across, y: (tr.y - tl.y) / across };
  const d = { x: (bl.x - tl.x) / down, y: (bl.y - tl.y) / down };
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(across * k));
  canvas.height = Math.max(1, Math.round(down * k));
  const c = canvas.getContext("2d");
  if (!c) return Promise.reject(new Error("no canvas"));
  const view: LayerView = {
    documentId: "capture",
    pageIndex: 0,
    userUnit: 1,
    toDevice: (p) => ({ x: ((p.x - tl.x) * r.x + (p.y - tl.y) * r.y) * k, y: ((p.x - tl.x) * d.x + (p.y - tl.y) * d.y) * k }),
    devicePerPt: k,
    dpr: 1,
    width: canvas.width,
    height: canvas.height,
    colors: { halo: "#ffffff", warning: "#b45309", selection: "#2563eb", fontFamily: "sans-serif" },
  };
  const done = () => new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("no image"))), "image/png"));
  if (outcome.kind === "image") {
    const img = new Image();
    return new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("image"));
      img.src = (outcome.markups[0] as Extract<Markup, { type: "image" }>).src;
    }).then(() => {
      c.drawImage(img, 0, 0, canvas.width, canvas.height);
      return done();
    });
  }
  paintMarkupsPreview(c, outcome.markups, view, null);
  return done();
}

/** Puts a capture on the clipboards and says so; Select is armed so Ctrl+V pastes it. */
export function receiveCapture(pending: Promise<CaptureData | null>): void {
  const result = pending.then((data) => (data ? { data, outcome: captureOutcome(data) } : null));
  // The system clipboard's item is made now, within the gesture; its PNG follows (Chrome, Edge, Safari).
  if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
    const png = result.then((r) => (r?.outcome ? capturePng(r.outcome, r.data.corners) : Promise.reject(new Error("empty"))));
    try {
      navigator.clipboard.write([new ClipboardItem({ "image/png": png })]).catch(() => {});
    } catch {
      // The browser would not: the app's clipboard still has it.
    }
  }
  void result.then((r) => {
    const outcome = r?.outcome ?? null;
    if (!outcome) {
      toast({ title: CAPTURE_EMPTY, description: "Drag a box over the drawing's lines or text.", variant: "warning" });
      return;
    }
    setClipboardMarkups(outcome.markups);
    setTool("select");
    const n = outcome.markups.length;
    if (outcome.kind === "image") {
      toast({ title: "Captured as an image", description: "No lines there (a scanned sheet): Ctrl+V pastes it as an image.", variant: "success" });
    } else {
      toast({
        title: `Captured ${n} ${n === 1 ? "item" : "items"}`,
        description: `${outcome.truncated ? `Only the first ${MAX_CAPTURE_MARKUPS} were taken. ` : ""}Ctrl+V pastes them as one group; Properties changes their colour; right-click → Add to Tool Chest.`,
        variant: "success",
      });
    }
  });
}

/** Installs the capture for the viewer; returns its removal. */
export function installCapture(): () => void {
  setCaptureSink(receiveCapture);
  return () => setCaptureSink(null);
}
