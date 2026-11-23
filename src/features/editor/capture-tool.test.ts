// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import type { CaptureData } from "@/features/viewer";

import { captureOutcome } from "./capture-tool";

const data = (over: Partial<CaptureData> = {}): CaptureData => ({
  documentId: "doc",
  pageIndex: 2,
  corners: [{ x: 0, y: 10 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 0 }],
  paths: [],
  truncated: false,
  texts: [],
  raster: null,
  ...over,
});

let n = 0;
const uuid = () => `00000000-0000-7000-8000-${String(++n).padStart(12, "0")}`;

describe("captureOutcome (Capture, 2026-11-24)", () => {
  it("lines become markups on the captured page, one group", () => {
    const out = captureOutcome(
      data({
        paths: [
          { points: [{ x: 1, y: 1 }, { x: 9, y: 1 }], closed: false, stroke: "#112233", fill: null, width: 0.5 },
          { points: [{ x: 1, y: 2 }, { x: 5, y: 8 }, { x: 9, y: 2 }], closed: true, stroke: "#112233", fill: null, width: 0.5 },
        ],
      }),
      "now",
      uuid,
    )!;
    expect(out.kind).toBe("vector");
    expect(out.markups.map((m) => m.type)).toEqual(["line", "polygon"]);
    expect(out.markups.every((m) => m.pageId === "doc:2" && m.groupId === out.markups[0].groupId)).toBe(true);
  });

  it("nothing there and no pixels: nothing", () => {
    expect(captureOutcome(data(), "now", uuid)).toBeNull();
  });

  it("text only is captured as text, not as an image", () => {
    const out = captureOutcome(data({ texts: [{ str: "A1", fontSize: 8, quad: [{ x: 1, y: 1 }, { x: 5, y: 1 }, { x: 5, y: 9 }, { x: 1, y: 9 }] }] }), "now", uuid)!;
    expect(out).toMatchObject({ kind: "vector", markups: [{ type: "typewriter", text: "A1" }] });
  });
});
