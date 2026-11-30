import { describe, expect, it, vi } from "vitest";

import { createRecentFiles, memoryRecentFilesBackend } from "@/lib/idb/recent-files";

import { handleOf, rememberHandle } from "./file-handles";
import { noteOpenedFile, reopenRecentFile } from "./recent-handles";

function fakeHandle(opts: { permission?: PermissionState; request?: PermissionState; gone?: boolean } = {}) {
  const file = new File([new Uint8Array([1, 2, 3])], "A101.pdf", { type: "application/pdf" });
  return {
    kind: "file",
    name: "A101.pdf",
    queryPermission: vi.fn(async () => opts.permission ?? "granted"),
    requestPermission: vi.fn(async () => opts.request ?? "granted"),
    getFile: vi.fn(async () => {
      if (opts.gone) throw new DOMException("gone", "NotFoundError");
      return file;
    }),
  } as unknown as FileSystemFileHandle & { requestPermission: ReturnType<typeof vi.fn> };
}

describe("recent drawings reopen", () => {
  it("remembers where an opened file came from, by its sha256", async () => {
    const store = createRecentFiles(memoryRecentFilesBackend());
    const file = new File([new Uint8Array([1, 2, 3])], "A101.pdf");
    const handle = fakeHandle();
    rememberHandle(file, handle);
    await noteOpenedFile(file, undefined, store);
    // sha256 of 01 02 03
    expect(await store.handleOf("039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81")).toBe(handle);
  });

  it("skips a file with no known place", async () => {
    const store = createRecentFiles(memoryRecentFilesBackend());
    await noteOpenedFile(new File([new Uint8Array([9])], "x.pdf"), "s", store);
    expect(await store.handleOf("s")).toBeNull();
  });

  it("reads the file straight from its handle, asking the browser when needed", async () => {
    const store = createRecentFiles(memoryRecentFilesBackend());
    const handle = fakeHandle({ permission: "prompt", request: "granted" });
    await store.remember("s", handle);
    const found = await reopenRecentFile("s", store);
    expect(found.file?.name).toBe("A101.pdf");
    expect(handle.requestPermission).toHaveBeenCalledOnce();
    expect(await handleOf(found.file!)).toBe(handle);
  });

  it("gives the old place back when the file moved or the browser says no", async () => {
    const store = createRecentFiles(memoryRecentFilesBackend());
    const gone = fakeHandle({ gone: true });
    await store.remember("gone", gone);
    expect(await reopenRecentFile("gone", store)).toEqual({ file: null, handle: gone });
    const denied = fakeHandle({ permission: "prompt", request: "denied" });
    await store.remember("denied", denied);
    expect(await reopenRecentFile("denied", store)).toEqual({ file: null, handle: denied });
    expect(await reopenRecentFile("never", store)).toEqual({ file: null, handle: null });
  });
});
