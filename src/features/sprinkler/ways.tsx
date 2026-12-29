"use client";
// Founder 2026-12-30: the Sprinkler button lists the four ways to design first; the one chosen shows
// only its own tools and settings, with a way back to the list.
import { ChevronLeft } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { useStore } from "zustand";

import { cx } from "@/components/ui/cx";
import { IconButton } from "@/components/ui/icon-button";
import { Tooltip } from "@/components/ui/tooltip";
import { SPRINKLER_WAYS, listSprinklerWays, sprinklerWayStore, type SprinklerWay } from "@/features/editor";

import { WayPicture } from "./way-pictures";

export const CHOOSE_WAY = "Choose how to design";
export const BACK_TO_WAYS = "All four ways";
/** Numbered: the founder calls them by their numbers. */
export const WAYS: Readonly<Record<SprinklerWay, { name: string; does: string }>> = {
  heads: { name: "1. Heads", does: "Click where each head goes." },
  flexi: { name: "2. Heads + flexi pipe", does: "Draw the pipe, then add heads beside it one by one, each on its own flexi." },
  exposed: { name: "3. Heads on exposed pipe", does: "Draw the pipe: heads come up right on it at the head spacing." },
  auto: { name: "4. Auto connect (advanced)", does: "Place the heads, then draw a pipe past them: it connects them all as you draw." },
};

/** The view's heading takes the focus the control just used had: that one is gone with the view it was in. */
function useHeadingFocus<T extends HTMLElement>(wanted = true) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (wanted && document.activeElement === document.body) ref.current?.focus({ preventScroll: true });
    // Only as the view comes up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return ref;
}

export function WayList({ onChoose }: { onChoose: (way: SprinklerWay) => void }) {
  const current = useStore(sprinklerWayStore, (s) => s.way);
  const heading = useHeadingFocus<HTMLHeadingElement>(current !== null);
  const id = useId();
  return (
    <section className="flex flex-col gap-2 p-3" aria-label={CHOOSE_WAY} data-testid="sprinkler-ways">
      <h3 ref={heading} tabIndex={-1} className="text-ws-sm font-semibold outline-none">
        {CHOOSE_WAY}
      </h3>
      <ul className="flex flex-col gap-2">
        {SPRINKLER_WAYS.map((way) => (
          <li key={way}>
            <Tooltip content={WAYS[way].does} side="right">
              <button
                type="button"
                aria-current={way === current || undefined}
                aria-labelledby={`${id}${way}`}
                data-way={way}
                onClick={() => onChoose(way)}
                className={cx(
                  "block w-full overflow-hidden rounded border text-left focus-ring",
                  "transition-[border-color,background-color] duration-[120ms] ease-out",
                  way === current ? "border-accent bg-accent-soft" : "border-strong bg-surface-2 hover:border-accent hover:bg-surface-3",
                )}
              >
                <WayPicture way={way} className="block w-full border-b border-border" />
                <span id={`${id}${way}`} className="block truncate px-2 py-1 text-ws-md font-semibold">
                  {WAYS[way].name}
                </span>
              </button>
            </Tooltip>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The way chosen, over its tools, and the way back to the four. */
export function WayHeader({ way }: { way: SprinklerWay }) {
  const heading = useHeadingFocus<HTMLHeadingElement>();
  return (
    <div className="flex items-center gap-1 border-b border-border px-1.5 py-1" data-testid="sprinkler-way" data-way={way}>
      <IconButton label={BACK_TO_WAYS} icon={ChevronLeft} size="sm" onClick={listSprinklerWays} />
      <h3 ref={heading} tabIndex={-1} className="min-w-0 flex-1 truncate text-ws-md font-semibold outline-none">
        {WAYS[way].name}
      </h3>
    </div>
  );
}
