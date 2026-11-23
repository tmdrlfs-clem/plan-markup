// Save (2026-11-24): where each opened PDF was read from on the computer (its
// File System Access handle, Chrome and Edge), so Save can write back there.
// Kept apart from file-save.ts so opening files does not load the export code.

/** Where each opened file was read from (its handle), by the File the tab shows (a drop's comes a moment later). */
const handles = new WeakMap<File, Promise<FileSystemFileHandle | null>>();

/** Open… and drops: `file` was read from `handle` (Save writes back there). */
export function rememberHandle(file: File, handle: FileSystemFileHandle | Promise<FileSystemFileHandle | null>): void {
  handles.set(file, Promise.resolve(handle).catch(() => null));
}

/** The handle `file` was read from, if known. */
export function handleOf(file: File): Promise<FileSystemFileHandle | null> | undefined {
  return handles.get(file);
}

type HandleItem = DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> };

/** A drop of files (Chrome, Edge): their handles, asked for during the drop event (later they are gone). */
export function rememberDropHandles(data: DataTransfer): void {
  const items = Array.from(data.items ?? []).filter((item) => item.kind === "file");
  const files = Array.from(data.files ?? []);
  if (items.length !== files.length) return;
  items.forEach((item, i) => {
    const get = (item as HandleItem).getAsFileSystemHandle;
    if (!get) return;
    rememberHandle(
      files[i],
      get.call(item).then((h) => (h && h.kind === "file" ? (h as FileSystemFileHandle) : null)),
    );
  });
}
