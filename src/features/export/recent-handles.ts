// Recent drawings reopen (2026-11-30): a recent drawing opens straight from the
// file it was last opened from on this computer (Chrome, Edge), after the
// browser's one-click "allow" when it asks. When the file moved or the browser
// says no, the PDF picker starts in the folder it was in.
// Kept apart from file-save.ts so opening files does not load the export code.

import { recentFiles, type RecentFiles } from "@/lib/idb/recent-files";

import { handleOf, rememberHandle } from "./file-handles";

async function sha256Hex(file: File): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** A drawing opened from `file`: remember where it was read from (nothing when that is not known). */
export async function noteOpenedFile(file: File, sha256?: string, store: RecentFiles = recentFiles()): Promise<void> {
  try {
    const handle = await (handleOf(file) ?? null);
    if (!handle) return;
    await store.remember(sha256 ?? (await sha256Hex(file)), handle);
  } catch {
    // Best effort.
  }
}

type ReadPermissioned = FileSystemFileHandle & {
  queryPermission?: (d: { mode: "read" }) => Promise<PermissionState>;
  requestPermission?: (d: { mode: "read" }) => Promise<PermissionState>;
};

export type RecentReopen =
  /** Read from where it was last opened (its handle kept for Save). */
  | { file: File; handle: FileSystemFileHandle }
  /** Not read: `handle` is where it was (null: never opened from this computer). */
  | { file: null; handle: FileSystemFileHandle | null };

/** Drawing `sha256`'s PDF, read from where it was last opened on this computer. Call it from a click (the browser may ask). */
export async function reopenRecentFile(sha256: string, store: RecentFiles = recentFiles()): Promise<RecentReopen> {
  const handle = await store.handleOf(sha256);
  if (!handle) return { file: null, handle: null };
  try {
    const h = handle as ReadPermissioned;
    let state: PermissionState = (await h.queryPermission?.({ mode: "read" })) ?? "granted";
    if (state === "prompt") state = (await h.requestPermission?.({ mode: "read" })) ?? "denied";
    if (state !== "granted") return { file: null, handle };
    const file = await handle.getFile();
    rememberHandle(file, handle);
    return { file, handle };
  } catch {
    return { file: null, handle }; // Moved, renamed or deleted.
  }
}

type OpenPicker = (options: {
  types?: { description: string; accept: Record<string, string[]> }[];
  startIn?: FileSystemHandle;
}) => Promise<FileSystemFileHandle[]>;

// Browser automation cannot drive the native pickers: there the hidden file input stands in.
function openPicker(): OpenPicker | null {
  if (typeof window === "undefined" || navigator.webdriver) return null;
  return (window as unknown as { showOpenFilePicker?: OpenPicker }).showOpenFilePicker ?? null;
}

/** Whether the browser's own PDF picker is there (else the file input). */
export function hasOpenPicker(): boolean {
  return openPicker() !== null;
}

const PDF_TYPES = [{ description: "PDF", accept: { "application/pdf": [".pdf"] } }];

/** One PDF from the browser's picker, starting next to `near` when given; null: cancelled or no picker. */
export async function pickOnePdf(near: FileSystemFileHandle | null): Promise<File | null> {
  const open = openPicker();
  if (!open) return null;
  let picked: FileSystemFileHandle[];
  try {
    picked = await open({ types: PDF_TYPES, ...(near ? { startIn: near } : {}) });
  } catch (e) {
    if ((e as { name?: string } | null)?.name === "AbortError" || !near) return null;
    // The old location is gone: start where the browser likes.
    try {
      picked = await open({ types: PDF_TYPES });
    } catch {
      return null;
    }
  }
  try {
    const file = await picked[0].getFile();
    rememberHandle(file, picked[0]);
    return file;
  } catch {
    return null;
  }
}
