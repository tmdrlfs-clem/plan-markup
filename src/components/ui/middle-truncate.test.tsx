// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MiddleTruncate } from "./middle-truncate";

describe("MiddleTruncate", () => {
  it("keeps the end of a long name, its revision, and says the whole name once", () => {
    const name = "ELH PRO-0055790-FS01 Sprinkler Layout Rev C.pdf";
    const { container } = render(<MiddleTruncate text={name} />);
    expect(container).toHaveTextContent(new RegExp(`^${name.replace(".", "\\.")}$`));
    const drawn = container.querySelector("[data-head]") as HTMLElement;
    expect(drawn).toHaveAttribute("aria-hidden", "true");
    expect(drawn.dataset.tail).toBe("yout Rev C.pdf");
    expect(`${drawn.dataset.head}${drawn.dataset.tail}`).toBe(name);
  });

  it("leaves a short name as it is", () => {
    render(<MiddleTruncate text="Level 17.pdf" />);
    expect(screen.getByText("Level 17.pdf")).toHaveClass("truncate");
  });
});
