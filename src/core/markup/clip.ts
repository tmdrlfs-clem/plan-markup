// Select Area (founder 2026-11-25, as Revu's Select/Snapshot paste): a box
// dragged over a drawing copies that part of the sheet as it is, vector and
// all. The part is kept as a one-page PDF of the box (the source page's own
// content, clipped to it), carried by an image markup next to its preview
// picture: the image markup is placed, moved and resized like any image, and
// export and print draw the PDF part, not the picture. Framework-free.

import { degrees, PDFDocument, rgb } from "@cantoo/pdf-lib";

type Point = { x: number; y: number };

/** The longest clip PDF kept in a markup (data URL characters; with its preview it stays under the row's limit). */
export const MAX_CLIP_PDF_LENGTH = 10_000_000;
export const CLIP_PDF_PATTERN = /^data:application\/pdf;base64,[A-Za-z0-9+/]+={0,2}$/;
const PREFIX = "data:application/pdf;base64,";

/** A box in PDF user space (unrotated page, y up). */
export type UserBox = { x0: number; y0: number; x1: number; y1: number };

export type ClipQuarter = 0 | 90 | 180 | 270;

/** `angle` (degrees, clockwise as shown) as a quarter turn. */
export function quarter(angle: number): ClipQuarter {
  return ((((Math.round(angle / 90) * 90) % 360) + 360) % 360) as ClipQuarter;
}

/**
 * The part of page `pageIndex` of `source` inside `box`, as a one-page PDF of the box's size, its
 * /Rotate `rotate` (how the sheet was turned on screen, so a viewer shows it as it was seen).
 */
export async function clipPdf(source: Uint8Array, pageIndex: number, box: UserBox, rotate: ClipQuarter): Promise<Uint8Array> {
  const src = await PDFDocument.load(source, { updateMetadata: false, ignoreEncryption: true });
  const page = src.getPage(pageIndex);
  const width = box.x1 - box.x0;
  const height = box.y1 - box.y0;
  if (!(width > 0 && height > 0)) throw new Error("Empty box");
  const out = await PDFDocument.create({ updateMetadata: false });
  const sheet = out.addPage([width, height]);
  // White behind, as the sheet is shown (and as the preview is), so it covers what it is pasted over.
  sheet.drawRectangle({ x: 0, y: 0, width, height, color: rgb(1, 1, 1) });
  if (page.node.Contents()) {
    const part = await out.embedPage(page, { left: box.x0, bottom: box.y0, right: box.x1, top: box.y1 });
    sheet.drawPage(part, { x: 0, y: 0 });
  }
  if (rotate) sheet.setRotation(degrees(rotate));
  return out.save({ useObjectStreams: true });
}

export function clipDataUrl(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return PREFIX + btoa(s);
}

/** The PDF in a clip data URL; null when it is not one. */
export function clipBytes(url: string): Uint8Array | null {
  if (!url.startsWith(PREFIX)) return null;
  try {
    const s = atob(url.slice(PREFIX.length));
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/**
 * The matrix (PDF a b c d e f) that draws a clip page of size `width` × `height` (unrotated, its
 * /Rotate `rotate`) onto the image markup's corners: p0 its top left as shown, p1 its top right, p3
 * its bottom left (user space).
 */
export function clipMatrix(width: number, height: number, rotate: ClipQuarter, corners: readonly [Point, Point, Point, Point]): [number, number, number, number, number, number] {
  // The unrotated page's points shown at the top left, top right and bottom left.
  const shown: Record<ClipQuarter, [Point, Point, Point]> = {
    0: [{ x: 0, y: height }, { x: width, y: height }, { x: 0, y: 0 }],
    90: [{ x: 0, y: 0 }, { x: 0, y: height }, { x: width, y: 0 }],
    180: [{ x: width, y: 0 }, { x: 0, y: 0 }, { x: width, y: height }],
    270: [{ x: width, y: height }, { x: width, y: 0 }, { x: 0, y: height }],
  };
  const [a, b, c] = shown[rotate];
  const [p, q, , r] = corners;
  // Solve x' = A x + C y + E, y' = B x + D y + F through the three pairs.
  const ux = { x: b.x - a.x, y: b.y - a.y };
  const vx = { x: c.x - a.x, y: c.y - a.y };
  const det = ux.x * vx.y - ux.y * vx.x;
  const du = { x: q.x - p.x, y: q.y - p.y };
  const dv = { x: r.x - p.x, y: r.y - p.y };
  // [A C; B D] · [ux vx] = [du dv]  →  [A C; B D] = [du dv] · inv([ux vx]).
  const i00 = vx.y / det;
  const i01 = -vx.x / det;
  const i10 = -ux.y / det;
  const i11 = ux.x / det;
  const A = du.x * i00 + dv.x * i10;
  const C = du.x * i01 + dv.x * i11;
  const B = du.y * i00 + dv.y * i10;
  const D = du.y * i01 + dv.y * i11;
  const E = p.x - (A * a.x + C * a.y);
  const F = p.y - (B * a.x + D * a.y);
  return [A, B, C, D, E, F];
}
