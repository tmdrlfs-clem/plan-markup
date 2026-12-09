import { describe, expect, it } from "vitest";

import type { Markup } from "@/core/schema/markup";

import { carriedId, carriedTo } from "./carry";

const P = "a".repeat(64);
const N = "b".repeat(64);
const E = "c".repeat(64);
const STYLE = { color: "#ff0000", width: 1, fontSize: 10 };
const ids = () => {
  let n = 0;
  return () => `01890a5d-ac96-774b-bcce-${String(++n).padStart(12, "0")}`;
};
const line = (id: string, doc: string, page = 0): Markup => ({ id, type: "line", pageId: `${doc}:${page}`, createdAt: "t", style: STYLE, points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] });

describe("markups carried to a new PDF of the pages (founder 2026-12-10)", () => {
  it("get a new id on another document (the server keeps an id to one drawing), and their old one back", () => {
    const newId = ids();
    const a = "01890a5d-ac96-774b-bcce-b302099a0a01";
    const onN = carriedId(P, N, a, newId);
    expect(onN).not.toBe(a);
    // Again to the same document (White-out redone): the same id, so the server updates it.
    expect(carriedId(P, N, a, newId)).toBe(onN);
    // Undo: back on the first document by the id the server and the editor know it by.
    expect(carriedId(N, P, onN, newId)).toBe(a);
    // On to a third document and back through the second.
    const onE = carriedId(N, E, onN, newId);
    expect(new Set([a, onN, onE]).size).toBe(3);
    expect(carriedId(E, N, onE, newId)).toBe(onN);
    // The same document: nothing changes.
    expect(carriedId(P, P, a, newId)).toBe(a);
  });

  it("put on the new document's pages, each by its id there; a head keeps its zone", () => {
    const newId = ids();
    const zone = { ...line("01890a5d-ac96-774b-bcce-b302099a0b01", P, 1), type: "zone" } as unknown as Markup;
    const head = { ...line("01890a5d-ac96-774b-bcce-b302099a0b02", P, 1), head: { zoneId: zone.id, kind: "row" } } as Markup;
    const moved = carriedTo(N, [
      { pageIndex: 0, markup: zone },
      { pageIndex: 0, markup: head },
    ], newId);
    expect(moved.map((m) => m.pageId)).toEqual([`${N}:0`, `${N}:0`]);
    expect(moved[0].id).not.toBe(zone.id);
    expect(moved[1].id).not.toBe(head.id);
    expect(moved[1].head?.zoneId).toBe(moved[0].id);
  });
});
