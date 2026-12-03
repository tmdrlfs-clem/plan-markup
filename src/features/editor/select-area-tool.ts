// Select Area (founder 2026-11-25, as Revu's Select and paste): a box dragged
// with the Select Area tool copies that part of the sheet as it is, vector and
// all (core/markup/clip.ts): an image markup carrying the part as a one-page
// PDF, its picture rendered from that PDF for the screen. Ctrl+V pastes it on
// any drawing (a new blank one too), where it is moved and resized as an
// image; export and print draw the PDF part, so it stays sharp at any size.
// Unlike Capture, nothing is turned into markups: what is copied is what the
// sheet shows. A part too large to keep as a PDF is copied as its picture.

import { toast } from "@/components/ui/toast-store";
import { pageIdOf } from "@/core/calibration/calibration";
import { uuidv7 } from "@/core/ids/uuid";
import { clipDataUrl, clipPdf, MAX_CLIP_PDF_LENGTH, quarter, type UserBox } from "@/core/markup/clip";
import { DEFAULT_MARKUP_STYLE, IMAGE_SRC_PATTERN, MAX_IMAGE_SRC_LENGTH, MAX_SAVED_MARKUP_LENGTH, type Markup } from "@/core/schema/markup";
import { setSelectAreaSink, setTool, viewerStore, type SelectAreaData } from "@/features/viewer";
import { RenderClient } from "@/workers/rpc";

import { setClipboardMarkups } from "./select-tool";

export const SELECT_AREA_SUBJECT = "Select Area";
export const SELECT_AREA_FAILED = "Could not copy that part of the drawing";
/** The picture shown on screen: its longer side in px, largest first (zoomed in, the PDF is drawn instead). */
export const PREVIEW_SIDES = [3072, 2048, 1536, 1024, 768, 512] as const;
/** The picture and the PDF together stay small enough to be saved (one request, under the host's limit). */
export const MAX_CLIP_TOTAL_LENGTH = MAX_SAVED_MARKUP_LENGTH;

export type SelectAreaDeps = {
  /** The drawing's bytes (the open file). */
  read: () => Promise<Uint8Array | null>;
  /** The clip PDF's picture as a PNG data URL, its longer side `side` px; null when it cannot be drawn. */
  preview: (pdf: Uint8Array, side: number) => Promise<string | null>;
};

/** The copied part as an image markup (with its PDF unless too large); null when nothing could be made. */
export async function selectAreaMarkup(
  area: SelectAreaData,
  deps: SelectAreaDeps,
  now = new Date().toISOString(),
  uuid: () => string = uuidv7,
): Promise<{ markup: Markup; vector: boolean } | null> {
  const source = await deps.read();
  if (!source) return null;
  const box: UserBox = area.box;
  const pdf = await clipPdf(source, area.pageIndex, box, quarter(area.rotate));
  const url = clipDataUrl(pdf);
  const pictures = new Map<number, string | null>();
  const pictureOf = async (side: number): Promise<string | null> => {
    if (!pictures.has(side)) {
      const src = await deps.preview(pdf.slice(), side);
      pictures.set(side, src && src.length <= MAX_IMAGE_SRC_LENGTH && IMAGE_SRC_PATTERN.test(src) ? src : null);
    }
    return pictures.get(side) ?? null;
  };
  const made = (src: string, keep: boolean) => {
    const markup = {
      id: uuid(),
      pageId: pageIdOf(area.documentId, area.pageIndex),
      createdAt: now,
      subject: SELECT_AREA_SUBJECT,
      style: DEFAULT_MARKUP_STYLE,
      type: "image",
      points: area.corners,
      src,
      ...(keep ? { pdf: url } : {}),
    } as Markup;
    return { markup, vector: keep };
  };
  // The largest picture within `room`: a picture's size goes with its area, so sides clearly too
  // large after the first one drawn are not drawn at all.
  const largestWithin = async (room: number): Promise<string | null> => {
    let seen: { side: number; length: number } | null = null;
    for (const side of PREVIEW_SIDES) {
      if (seen && seen.length * (side / seen.side) ** 2 > room * 1.5) continue;
      const src = await pictureOf(side);
      if (src) seen = { side, length: src.length };
      if (src && src.length <= room) return src;
    }
    return null;
  };
  // The PDF with the largest picture that fits beside it; else the largest picture alone.
  if (url.length <= MAX_CLIP_PDF_LENGTH && url.length < MAX_CLIP_TOTAL_LENGTH) {
    const src = await largestWithin(MAX_CLIP_TOTAL_LENGTH - url.length);
    if (src) return made(src, true);
  }
  const src = await largestWithin(MAX_CLIP_TOTAL_LENGTH);
  if (src) return made(src, false);
  return null;
}

/** The open drawing's bytes. */
async function readOpenFile(): Promise<Uint8Array | null> {
  const file = viewerStore.getState().file;
  if (!file) return null;
  try {
    return new Uint8Array(await file.arrayBuffer());
  } catch {
    return null;
  }
}

/** The clip's picture, drawn by pdf.js in a render worker of its own (closed after). */
async function renderPreview(pdf: Uint8Array, side: number): Promise<string | null> {
  const client = new RenderClient(() => new Worker(new URL("../../workers/render.worker.ts", import.meta.url), { type: "module" }), { attachErrorReporting: false });
  try {
    const bytes = pdf.buffer as ArrayBuffer;
    await client.request("render.open", { bytes }, { transfer: [bytes] }).promise;
    const { tile } = await client.request("render.preview", { page: 1, maxWidth: side, maxHeight: side }).promise;
    const canvas = document.createElement("canvas");
    canvas.width = tile.bitmap.width;
    canvas.height = tile.bitmap.height;
    const c = canvas.getContext("2d");
    if (!c) return null;
    c.drawImage(tile.bitmap, 0, 0);
    tile.bitmap.close?.();
    return canvas.toDataURL("image/png");
  } catch {
    return null;
  } finally {
    client.terminate();
  }
}

const browserDeps: SelectAreaDeps = { read: readOpenFile, preview: renderPreview };

/** Copies the box's part of the sheet to the app's clipboard; Select is armed so Ctrl+V pastes it. */
export function receiveSelectArea(area: SelectAreaData, deps: SelectAreaDeps = browserDeps): Promise<void> {
  return selectAreaMarkup(area, deps)
    .catch(() => null)
    .then((made) => {
      if (!made) {
        toast({ title: SELECT_AREA_FAILED, description: "The drawing's file could not be read here.", variant: "danger" });
        return;
      }
      setClipboardMarkups([made.markup]);
      setTool("select");
      toast({
        title: "Copied",
        description: made.vector
          ? "Ctrl+V pastes it on any drawing (a new blank one too); drag its corners to resize. It stays sharp when saved and printed."
          : "That part is too large to keep as a PDF: it is copied as a picture. Ctrl+V pastes it.",
        variant: "success",
      });
    });
}

/** Installs Select Area for the viewer; returns its removal. */
export function installSelectArea(): () => void {
  setSelectAreaSink((area) => void receiveSelectArea(area));
  return () => setSelectAreaSink(null);
}
