"use client";

// How the tool in use works, in a strip over the foot of the drawing (design
// review 2026-12-30). It used to be a one-line notice under the toolbar: it cut
// the text off and pushed the drawing down whenever a tool was picked. Clicks go
// through it to the drawing; Hide keeps that tool's hint away until a reload.

import { X } from "lucide-react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

import { IconButton } from "@/components/ui/icon-button";
import { dimensionPickStore, headPlaceStore, pipeDrawStore, pipeSettingsStore, zoneDrawStore } from "@/features/editor";
import { hasDocument, viewerStore } from "@/features/viewer";

import { SNAP_PARTIAL_NOTE, toolHintOf } from "./tool-hints";

/** The hints hidden in this session (by their text: a tool has another one per mode). */
export const hiddenToolHints = createStore<{ hidden: readonly string[] }>(() => ({ hidden: [] }));

export function ToolHint() {
  const open = useStore(viewerStore, hasDocument);
  const tool = useStore(viewerStore, (s) => s.tool);
  const partial = useStore(viewerStore, (s) => s.snapPartial);
  const heads = useStore(headPlaceStore, (s) => s.heads);
  const picking = useStore(dimensionPickStore, (s) => s.dimensions === true);
  const pipes = useStore(pipeDrawStore, (s) => s.on);
  const connects = useStore(pipeSettingsStore, (s) => s.heads !== "along");
  const room = useStore(zoneDrawStore, (s) => s.tool);
  const hidden = useStore(hiddenToolHints, (s) => s.hidden);
  const hint = open ? toolHintOf(tool, { heads, picking, pipes, connects, room }) : null;
  if (!hint || hidden.includes(hint)) return null;
  const at = hint.indexOf(": ");
  return (
    <div className="pointer-events-none absolute inset-x-4 bottom-3 z-panel flex justify-center">
      <div
        role="status"
        data-testid="tool-hint"
        className="flex max-w-[680px] items-start gap-2 rounded-sm border border-strong bg-surface-1 py-1.5 pl-3 pr-1 text-ws-sm text-text shadow-1"
      >
        <p className="min-w-0 text-pretty py-0.5">
          <span className="font-semibold">{hint.slice(0, at)}</span>
          {hint.slice(at)}
          {partial ? ` ${SNAP_PARTIAL_NOTE}` : null}
        </p>
        <IconButton
          label="Hide this hint"
          icon={X}
          size="xs"
          className="pointer-events-auto"
          onClick={() => hiddenToolHints.setState((s) => ({ hidden: [...s.hidden, hint] }))}
        />
      </div>
    </div>
  );
}
