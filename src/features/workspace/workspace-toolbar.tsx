"use client";

import { useStore } from "zustand";

import { Toolbar } from "@/components/ui/toolbar";
import { TextFormatBar } from "@/features/editor";
import { hasDocument, viewerStore } from "@/features/viewer";

import { NO_DRAWING } from "./command-items";
import { RearrangeBar, ToolsContextMenu } from "./rearrange-tools";
import { LayoutSurface, layoutItemInfo } from "./tool-rail";

export { NO_DRAWING };

const describe = (id: string) => layoutItemInfo(id)?.label ?? null;

/** Row 2: the text format bar while a drawing is open. */
function ToolOptions() {
  const open = useStore(viewerStore, hasDocument);
  if (open) return <TextFormatBar />;
  return (
    <div data-testid="tool-options" className="flex h-9 items-center border-b border-border bg-surface-2 px-3 text-ws-sm text-muted">
      Select a tool to see its options
    </div>
  );
}

/**
 * Row 1: document and view commands (and any tool the user moved here; customizable
 * tools, founder 2026-11-24). Row 2: options of the active tool.
 */
export function WorkspaceToolbar({ onOpen, author = "" }: { onOpen: () => void; author?: string }) {
  return (
    <>
      <ToolsContextMenu describe={describe}>
        <Toolbar aria-label="Document" className="overflow-x-auto overflow-y-hidden border-b border-border">
          <LayoutSurface surface="toolbar" env={{ onOpen, author }} />
        </Toolbar>
      </ToolsContextMenu>
      <RearrangeBar />
      <ToolOptions />
    </>
  );
}
