// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ADVISORY_NOTICE } from "@/core/sprinkler/report";
import { Landing } from "./landing";
import { FAQ, FEATURE_GROUPS, ROLES, STEPS } from "./landing-content";
import { REVIEW_ROWS } from "./review-demo";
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
      ["How it works", "how"],
      ["Features", "features"],
      ["Sprinklers", "sprinklers"],
      ["Questions", "faq"],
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
    const demo = container.querySelector<HTMLElement>(".lp-demo")!;
    expect(within(demo).getByRole("table", { name: "Markups" })).toBeInTheDocument();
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
    expect(heads.querySelectorAll(".lp-head-cover")).toHaveLength(10);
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

describe("Landing sections under the hero", () => {
  it("numbers the four steps in order", () => {
    render(<Landing />);
    const how = screen.getByRole("region", { name: "From a PDF to an issued set" });
    expect(within(how).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(STEPS.map((s) => s.title));
  });

  it("gives each job its own section and demo", () => {
    render(<Landing />);
    for (const role of ROLES) {
      const section = screen.getByRole("region", { name: role.title });
      expect(within(section).getAllByRole("listitem").length).toBeGreaterThanOrEqual(role.points.length);
    }
    expect(screen.getByRole("button", { name: "Fill the room: press and hold" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Filter by status" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Insert a page after A-101" })).toBeInTheDocument();
  });

  it("fills the room only while held, and clears on the next press", () => {
    const { container } = render(<Landing />);
    const fill = container.querySelector(".lp-fill")!;
    const target = screen.getByRole("button", { name: "Fill the room: press and hold" });
    fireEvent.keyDown(target, { key: " " });
    expect(fill).toHaveAttribute("data-state", "filling");
    fireEvent.keyUp(target, { key: " " });
    expect(fill).toHaveAttribute("data-state", "idle");
    fireEvent.keyDown(target, { key: " " });
    const flood = container.querySelector(".lp-fill-flood")!;
    const done = new Event("transitionend", { bubbles: true });
    Object.defineProperty(done, "propertyName", { value: "transform" });
    fireEvent(flood, done);
    expect(fill).toHaveAttribute("data-state", "filled");
    expect(screen.getByText(/32\.0 m², from one press/)).toBeInTheDocument();
    fireEvent.keyUp(target, { key: " " });
    expect(fill).toHaveAttribute("data-state", "filled");
    fireEvent.keyDown(target, { key: "Enter" });
    expect(fill).toHaveAttribute("data-state", "idle");
  });

  it("filters the Markups list by status", () => {
    render(<Landing />);
    const bar = screen.getByRole("group", { name: "Filter by status" });
    const rows = () => within(screen.getByRole("table", { name: /^Markups/ })).getAllByRole("row").length - 1;
    expect(rows()).toBe(REVIEW_ROWS.length);
    fireEvent.click(within(bar).getByRole("button", { name: "Rejected" }));
    expect(within(bar).getByRole("button", { name: "Rejected" })).toHaveAttribute("aria-pressed", "true");
    expect(rows()).toBe(REVIEW_ROWS.filter((r) => r.status === "Rejected").length);
    fireEvent.click(within(bar).getByRole("button", { name: "All" }));
    expect(rows()).toBe(REVIEW_ROWS.length);
  });

  it("inserts a page after A-101 and deletes it again", () => {
    render(<Landing />);
    const strip = screen.getByRole("list", { name: "Pages" });
    const shown = () => within(strip).getAllByRole("listitem").map((li) => li.textContent);
    expect(shown()).toEqual(["A-100", "A-101", "A-102", "A-103"]);
    fireEvent.click(screen.getByRole("button", { name: "Insert a page after A-101" }));
    expect(screen.getByText("SK-01 is page 3 of 5.")).toBeInTheDocument();
    expect(shown()).toContain("SK-01");
    fireEvent.click(screen.getByRole("button", { name: "Delete SK-01" }));
    expect(shown()).toEqual(["A-100", "A-101", "A-102", "A-103"]);
  });

  it("answers the questions", () => {
    render(<Landing />);
    const faq = screen.getByRole("region", { name: "Questions" });
    expect(within(faq).getAllByRole("group")).toHaveLength(FAQ.length);
    for (const f of FAQ) expect(within(faq).getByText(f.q)).toBeInTheDocument();
  });
});
