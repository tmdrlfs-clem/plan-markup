"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { cx } from "./cx";

/**
 * The card a wide table sits in: on a narrow screen the table scrolls inside it and the page stays
 * put. `relative` matters: a screen-reader-only cell is positioned, and without it that cell belongs
 * to the page and widens it (design review 2026-12-30: the admin pages scrolled sideways on a phone).
 * While it scrolls it takes the focus and a name, so the arrow keys can scroll it (a group, not a
 * region: the section around it is often the region of that name).
 */
export function TableScroll({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const box = ref.current;
    if (!box || typeof ResizeObserver !== "function") return;
    const measure = () => setScrolls(box.scrollWidth > box.clientWidth + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    if (box.firstElementChild) observer.observe(box.firstElementChild);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      {...(scrolls ? { role: "group", "aria-label": label, tabIndex: 0 } : {})}
      className={cx("relative overflow-x-auto rounded border border-border bg-surface-2 shadow-1 focus-ring", className)}
    >
      {children}
    </div>
  );
}
