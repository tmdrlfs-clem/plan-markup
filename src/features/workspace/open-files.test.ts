// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

const openDocuments = vi.fn<(files: File[]) => void>();
vi.mock("@/features/viewer", () => ({ openDocuments: (files: File[]) => openDocuments(files) }));

import { handleOf, rememberHandle } from "@/features/export/file-handles";

import { openFiles } from "./open-files";

afterEach(() => openDocuments.mockReset());

/** A file read from the disk: once the file there changes, reading it fails (as Chrome does). */
function diskFile(name: string, text: string) {
  const file = new File([text], name, { type: "application/pdf" });
  const read = file.arrayBuffer.bind(file);
  let changed = false;
  file.arrayBuffer = () => (changed ? Promise.reject(new DOMException("changed", "NotReadableError")) : read());
  file.slice = ((...args: Parameters<Blob["slice"]>) => (changed ? new Blob([]) : Blob.prototype.slice.apply(file, args))) as Blob["slice"];
  return { file, change: () => (changed = true) };
}

describe("openFiles (Save, 2026-11-24)", () => {
  it("opens a copy held in memory, which stays readable after the file on the computer changes, and keeps its handle", async () => {
    const { file, change } = diskFile("plan.pdf", "%PDF-1.7 plan");
    const handle = { kind: "file", name: "plan.pdf" } as unknown as FileSystemFileHandle;
    rememberHandle(file, handle);
    openFiles([file]);
    await vi.waitFor(() => expect(openDocuments).toHaveBeenCalledTimes(1));
    const shown = openDocuments.mock.calls[0][0][0];
    expect(shown).not.toBe(file);
    expect(shown.name).toBe("plan.pdf");
    change();
    await expect(file.arrayBuffer()).rejects.toThrow();
    expect(new TextDecoder().decode(await shown.arrayBuffer())).toBe("%PDF-1.7 plan");
    expect(await handleOf(shown)).toBe(handle);
  });
});
