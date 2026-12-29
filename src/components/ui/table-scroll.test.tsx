// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TableScroll } from "./table-scroll";

describe("TableScroll", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is a named, focusable group only while its table is wider than it", () => {
    let measure = () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          measure = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    render(
      <TableScroll label="Members">
        <table />
      </TableScroll>,
    );
    const box = screen.getByRole("table").parentElement as HTMLElement;
    // Its positioned contents stay inside it (they do not widen the page).
    expect(box).toHaveClass("relative", "overflow-x-auto");
    expect(screen.queryByRole("group")).not.toBeInTheDocument();
    Object.defineProperty(box, "scrollWidth", { value: 700, configurable: true });
    Object.defineProperty(box, "clientWidth", { value: 340, configurable: true });
    act(() => measure());
    expect(screen.getByRole("group", { name: "Members" })).toHaveAttribute("tabindex", "0");
    Object.defineProperty(box, "clientWidth", { value: 700, configurable: true });
    act(() => measure());
    expect(screen.queryByRole("group")).not.toBeInTheDocument();
  });
});
