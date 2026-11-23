// The tool layout on the client (customizable tools, founder 2026-11-24).
//
// The workspace page passes the profile's layout (null: none stored yet); a
// copy per user in localStorage is the fallback when the profile has none or
// could not be read. Every change shows at once, goes to localStorage and,
// a moment later, to the profile.

import { useLayoutEffect } from "react";
import { createStore } from "zustand/vanilla";

import { toast } from "@/components/ui/toast-store";

import { defaultLayout, normalizeLayout, sameLayout, type ToolLayout } from "./tool-layout";
import { setToolLayout } from "./tool-layout-actions";

export interface ToolLayoutState {
  layout: ToolLayout;
  /** Rearranging on the toolbar and rail themselves (drag to move). */
  editing: boolean;
  /** The Customize tools dialog. */
  customizing: boolean;
}

export const toolLayoutStore = createStore<ToolLayoutState>(() => ({ layout: defaultLayout(), editing: false, customizing: false }));

export function updateToolLayout(change: (layout: ToolLayout) => ToolLayout): void {
  const current = toolLayoutStore.getState().layout;
  const next = change(current);
  if (next !== current && !sameLayout(next, current)) toolLayoutStore.setState({ layout: next });
}

export function resetToolLayout(): void {
  updateToolLayout(() => defaultLayout());
}

export function startRearranging(): void {
  toolLayoutStore.setState({ editing: true });
}
export function stopRearranging(): void {
  toolLayoutStore.setState({ editing: false });
}
export function openCustomizeTools(): void {
  toolLayoutStore.setState({ customizing: true, editing: false });
}
export function closeCustomizeTools(): void {
  toolLayoutStore.setState({ customizing: false });
}

export const toolLayoutKey = (userId: string) => `pm.toolLayout.v1:${userId}`;

function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export function readStoredToolLayout(userId: string, store: Storage | undefined = storage()): ToolLayout | null {
  try {
    const value = store?.getItem(toolLayoutKey(userId));
    return value ? normalizeLayout(JSON.parse(value)) : null;
  } catch {
    return null;
  }
}

function storeToolLayout(userId: string, layout: ToolLayout, store: Storage | undefined = storage()): void {
  try {
    store?.setItem(toolLayoutKey(userId), JSON.stringify(layout));
  } catch {
    // Storage full or blocked: the profile still has it.
  }
}

const SAVE_DEBOUNCE_MS = 800;

/**
 * Loads the layout (the profile's `initial`, else this browser's copy, else the
 * default) and saves every later change. Mounted once in the workspace.
 */
export function useToolLayoutPersistence(userId: string, initial: unknown, save: typeof setToolLayout = setToolLayout): void {
  useLayoutEffect(() => {
    const fromProfile = initial === null || initial === undefined ? null : normalizeLayout(initial);
    toolLayoutStore.setState({ layout: fromProfile ?? readStoredToolLayout(userId) ?? defaultLayout(), editing: false, customizing: false });

    let timer: ReturnType<typeof setTimeout> | undefined;
    let warned = false;
    const send = () => {
      timer = undefined;
      save(toolLayoutStore.getState().layout)
        .then((result) => {
          if (result.ok || warned) return;
          warned = true;
          toast({ title: "Your tool layout could not be saved to your account", description: "It is kept in this browser. Try again shortly.", variant: "danger" });
        })
        .catch(() => undefined);
    };
    const flush = () => {
      if (timer === undefined) return;
      clearTimeout(timer);
      send();
    };
    const unsubscribe = toolLayoutStore.subscribe((state, previous) => {
      if (state.layout === previous.layout) return;
      storeToolLayout(userId, state.layout);
      clearTimeout(timer);
      timer = setTimeout(send, SAVE_DEBOUNCE_MS);
    });
    window.addEventListener("pagehide", flush);
    return () => {
      unsubscribe();
      window.removeEventListener("pagehide", flush);
      flush();
      // The next user starts from their own layout.
      toolLayoutStore.setState({ layout: defaultLayout(), editing: false, customizing: false });
    };
  }, [userId, initial, save]);
}
