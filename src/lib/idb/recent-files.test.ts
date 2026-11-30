import { describe, expect, it } from "vitest";

import { createRecentFiles, MAX_RECENT_FILES, memoryRecentFilesBackend } from "./recent-files";

const handle = (name: string) => ({ kind: "file", name }) as unknown as FileSystemFileHandle;

describe("recent files", () => {
  it("keeps the newest handle per drawing", async () => {
    const store = createRecentFiles(memoryRecentFilesBackend());
    await store.remember("a", handle("A101.pdf"));
    await store.remember("a", handle("A101 rev B.pdf"));
    expect((await store.handleOf("a"))?.name).toBe("A101 rev B.pdf");
    expect(await store.handleOf("b")).toBeNull();
    expect([...(await store.known(["a", "b"]))]).toEqual(["a"]);
  });

  it("drops the oldest past the limit", async () => {
    let t = 0;
    const store = createRecentFiles(memoryRecentFilesBackend(), () => ++t);
    for (let i = 0; i <= MAX_RECENT_FILES; i++) await store.remember(`s${i}`, handle(`${i}.pdf`));
    expect(await store.handleOf("s0")).toBeNull();
    expect(await store.handleOf(`s${MAX_RECENT_FILES}`)).not.toBeNull();
  });

  it("knows nothing without storage, and never throws", async () => {
    const none = createRecentFiles(null);
    await none.remember("a", handle("x.pdf"));
    expect(await none.handleOf("a")).toBeNull();
    const broken = createRecentFiles({
      get: async () => Promise.reject(new Error("x")),
      put: async () => Promise.reject(new Error("x")),
      all: async () => [],
      remove: async () => undefined,
    });
    await broken.remember("a", handle("x.pdf"));
    expect(await broken.handleOf("a")).toBeNull();
    expect((await broken.known(["a"])).size).toBe(0);
  });
});
