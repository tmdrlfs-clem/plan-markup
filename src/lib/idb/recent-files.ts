// Recent drawings reopen (2026-11-30): where each drawing's PDF was opened from
// on this computer (its File System Access handle, Chrome and Edge), by the
// drawing's sha256, so a recent drawing opens again without looking for it.
// The browser never tells the app the file's path; the handle is what it keeps.
//
// Best effort: no error reaches the user. A failed read is "not known", a
// failed write is skipped. At most MAX_RECENT_FILES entries, oldest dropped.

import { openDB, type DBSchema, type IDBPDatabase } from "idb";

export const MAX_RECENT_FILES = 100;

export type RecentFileEntry = { sha256: string; handle: FileSystemFileHandle; savedAt: number };

export interface RecentFilesBackend {
  get(sha256: string): Promise<RecentFileEntry | undefined>;
  put(entry: RecentFileEntry): Promise<void>;
  all(): Promise<RecentFileEntry[]>;
  remove(shas: readonly string[]): Promise<void>;
}

export interface RecentFiles {
  /** `sha256`'s PDF was opened (or saved) from `handle`. */
  remember(sha256: string, handle: FileSystemFileHandle): Promise<void>;
  /** The handle `sha256` was last opened from, if known. */
  handleOf(sha256: string): Promise<FileSystemFileHandle | null>;
  /** Which of `shas` have a known handle. */
  known(shas: readonly string[]): Promise<Set<string>>;
}

export function createRecentFiles(backend: RecentFilesBackend | null, now: () => number = Date.now): RecentFiles {
  return {
    async remember(sha256, handle) {
      if (!backend) return;
      try {
        await backend.put({ sha256, handle, savedAt: now() });
        const entries = await backend.all();
        if (entries.length > MAX_RECENT_FILES) {
          const oldest = entries.sort((a, b) => a.savedAt - b.savedAt).slice(0, entries.length - MAX_RECENT_FILES);
          await backend.remove(oldest.map((e) => e.sha256));
        }
      } catch {
        // Skipped.
      }
    },
    async handleOf(sha256) {
      if (!backend) return null;
      try {
        return (await backend.get(sha256))?.handle ?? null;
      } catch {
        return null;
      }
    },
    async known(shas) {
      const found = new Set<string>();
      if (!backend) return found;
      for (const sha of shas) {
        try {
          if (await backend.get(sha)) found.add(sha);
        } catch {
          // Not known.
        }
      }
      return found;
    },
  };
}

/** In memory (tests). */
export function memoryRecentFilesBackend(): RecentFilesBackend {
  const entries = new Map<string, RecentFileEntry>();
  return {
    get: async (sha) => entries.get(sha),
    put: async (entry) => void entries.set(entry.sha256, entry),
    all: async () => [...entries.values()],
    remove: async (shas) => shas.forEach((sha) => entries.delete(sha)),
  };
}

interface RecentFilesDb extends DBSchema {
  files: { key: string; value: RecentFileEntry };
}

/** IndexedDB (the browser); null where there is none. */
function indexedDbBackend(): RecentFilesBackend | null {
  if (typeof indexedDB === "undefined") return null;
  let opened: Promise<IDBPDatabase<RecentFilesDb>> | null = null;
  const db = () =>
    (opened ??= openDB<RecentFilesDb>("pm-recent-files", 1, {
      upgrade(d) {
        d.createObjectStore("files", { keyPath: "sha256" });
      },
    }));
  return {
    get: async (sha) => (await db()).get("files", sha),
    put: async (entry) => void (await (await db()).put("files", entry)),
    all: async () => (await db()).getAll("files"),
    remove: async (shas) => {
      const tx = (await db()).transaction("files", "readwrite");
      await Promise.all([...shas.map((sha) => tx.store.delete(sha)), tx.done]);
    },
  };
}

let shared: RecentFiles | null = null;

/** This browser's recent files. */
export function recentFiles(): RecentFiles {
  return (shared ??= createRecentFiles(indexedDbBackend()));
}
