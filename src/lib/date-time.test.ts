import { describe, expect, it } from "vitest";

import { formatDateTime, formatTime } from "./date-time";

describe("date-time", () => {
  it("writes the day first, whatever the browser's language", () => {
    expect(formatDateTime(new Date(2026, 11, 30, 14, 5).toISOString())).toBe("30 Dec 2026, 14:05");
    expect(formatDateTime(new Date(2026, 6, 1, 0, 5).toISOString())).toMatch(/^1 Jul 2026, (00|24):05$/);
    expect(formatTime(new Date(2026, 11, 30, 9, 5, 7).getTime())).toBe("09:05:07");
  });

  it("says nothing for what is not a date", () => {
    expect(formatDateTime("soon")).toBe("");
  });
});
