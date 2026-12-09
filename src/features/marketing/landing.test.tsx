// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ADVISORY_NOTICE } from "@/core/sprinkler/report";
import { FEATURE_GROUPS, Landing } from "./landing";
import { JOBS } from "./sheet-demo";
import { cloudPath } from "./sheet-drawing";

describe("Landing", () => {
  it("says what the product does and leads to sign-in", () => {
    render(<Landing />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Measure, mark up and edit construction drawings in your browser.");
    const signIn = screen.getAllByRole("link", { name: "Sign in" });
    expect(signIn.length).toBeGreaterThanOrEqual(2);
    for (const a of signIn) expect(a).toHaveAttribute("href", "/sign-in");
  });

  it("has one main landmark, a skip link to it and in-page section links", () => {
    const { container } = render(<Landing />);
    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Skip to content" })).toHaveAttribute("href", "#content");
    expect(container.querySelector("#content")).not.toBeNull();
    for (const [name, id] of [
      ["Features", "features"],
      ["Sprinklers", "sprinklers"],
    ]) {
      expect(screen.getByRole("link", { name })).toHaveAttribute("href", `#${id}`);
      expect(container.querySelector(`#${id}`)).not.toBeNull();
    }
  });

  it("shows the takeoff layer first and switches layers from the tabs", () => {
    const { container } = render(<Landing />);
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(JOBS.map((j) => `${j.name}${j.who}`));
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("img", { name: JOBS[0].alt })).toBeInTheDocument();
    expect(container.querySelectorAll(".lp-layer.is-on")).toHaveLength(1);
    expect(container.querySelector(".lp-layer.is-on .lp-mk-takeoff")).not.toBeNull();
    expect(container.querySelectorAll(".lp-mk-takeoff .lp-count")).toHaveLength(12);
    expect(screen.getByRole("table", { name: "Measurements" })).toBeInTheDocument();

    fireEvent.click(tabs[1]);
    expect(tabs[1]).toHaveAttribute("aria-selected", "true");
    expect(container.querySelector(".lp-layer.is-on .lp-mk-review")).not.toBeNull();
    expect(screen.getByRole("table", { name: "Markups" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: JOBS[1].alt })).toBeInTheDocument();
  });

  it("moves between tabs with the arrow keys, wrapping at the ends", () => {
    const { container } = render(<Landing />);
    const tabs = screen.getAllByRole("tab");
    const list = screen.getByRole("tablist");
    fireEvent.keyDown(list, { key: "ArrowLeft" });
    expect(tabs[2]).toHaveAttribute("aria-selected", "true");
    expect(tabs[2]).toHaveFocus();
    expect(container.querySelector(".lp-layer.is-on .lp-mk-edit")).not.toBeNull();
    fireEvent.keyDown(list, { key: "ArrowRight" });
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    expect(tabs.filter((t) => t.tabIndex === 0)).toEqual([tabs[0]]);
  });

  it("lists the feature groups", () => {
    render(<Landing />);
    const features = screen.getByRole("region", { name: "Everything you do to a drawing set" });
    expect(within(features).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(FEATURE_GROUPS.map((g) => g.title));
  });

  it("carries the sprinkler drawing, the advisory notice and the trademark note", () => {
    render(<Landing />);
    const heads = screen.getByRole("img", { name: /ten sprinkler heads placed/ });
    expect(heads.querySelectorAll(".lp-head")).toHaveLength(10);
    expect(screen.getByText(ADVISORY_NOTICE)).toBeInTheDocument();
    expect(screen.getByText(/not affiliated with or endorsed by Bluebeam, Inc\./)).toBeInTheDocument();
  });
});

describe("cloudPath", () => {
  it("closes a clockwise run of outward arcs around the rectangle", () => {
    const d = cloudPath(0, 0, 100, 50, 25);
    expect(d.startsWith("M0 0")).toBe(true);
    expect(d.endsWith("Z")).toBe(true);
    expect(d.match(/a/g)).toHaveLength(4 + 2 + 4 + 2);
    expect(d).not.toContain(" 0 0 0 ");
  });
});
