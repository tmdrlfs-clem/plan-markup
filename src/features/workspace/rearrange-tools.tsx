"use client";

// Rearranging the toolbar and the rail in place (customizable tools, founder
// 2026-11-24): drag a button to another spot or to the other surface; the
// keyboard picks one up with Space or Enter and moves it with the arrows.
// The same drag rules serve the Manage tools dialog's lists.

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  closestCenter,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, horizontalListSortingStrategy, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useStore } from "zustand";

import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { cx } from "@/components/ui/cx";
import { toast } from "@/components/ui/toast-store";

import { ALWAYS_SHOWN, isSeparator, removeSeparator, setHidden, surfaceOf, switchSurface, type Surface, type ToolLayout } from "./tool-layout";
import { openManageTools, resetToolLayout, startRearranging, stopRearranging, toolLayoutStore, updateToolLayout } from "./tool-layout-store";

const SURFACE_PREFIX = "surface:";
/** The droppable id of a surface (its empty space, or all of it when it is empty). */
export const surfaceDropId = (surface: Surface, scope = "") => `${SURFACE_PREFIX}${scope}${surface}`;

function targetSurface(layout: ToolLayout, overId: string, scope: string): Surface | null {
  if (overId.startsWith(SURFACE_PREFIX + scope)) {
    const surface = overId.slice(SURFACE_PREFIX.length + scope.length);
    return surface === "toolbar" || surface === "rail" ? surface : null;
  }
  return surfaceOf(layout, overId.slice(scope.length));
}

/**
 * The drag rules on a layout. `scope` prefixes the sortable ids (the dialog's
 * rows use their own ids, so they never collide with the buttons').
 */
export function dragOverLayout(layout: ToolLayout, activeId: string, overId: string, scope = ""): ToolLayout {
  const id = activeId.slice(scope.length);
  const from = surfaceOf(layout, id);
  const to = targetSurface(layout, overId, scope);
  if (!from || !to || from === to) return layout;
  const over = overId.slice(scope.length);
  const list = layout[to];
  const at = overId.startsWith(SURFACE_PREFIX) ? list.length : list.indexOf(over);
  const next: ToolLayout = { toolbar: layout.toolbar.filter((v) => v !== id), rail: layout.rail.filter((v) => v !== id), hidden: layout.hidden };
  next[to].splice(at < 0 ? next[to].length : at, 0, id);
  return next;
}

export function dragEndLayout(layout: ToolLayout, activeId: string, overId: string, scope = ""): ToolLayout {
  const moved = dragOverLayout(layout, activeId, overId, scope);
  if (moved !== layout) return moved;
  const id = activeId.slice(scope.length);
  const over = overId.slice(scope.length);
  const surface = surfaceOf(layout, id);
  if (!surface || overId.startsWith(SURFACE_PREFIX) || id === over) return layout;
  const list = layout[surface];
  const from = list.indexOf(id);
  const to = list.indexOf(over);
  if (from < 0 || to < 0) return layout;
  return { ...layout, [surface]: arrayMove(list, from, to) };
}

/** Pointer first (dropping onto the other surface), the nearest item otherwise. */
const collisions: CollisionDetection = (args) => {
  const within = pointerWithin(args);
  return within.length > 0 ? within : closestCenter(args);
};

/** A DndContext applying drags to the tool layout (`scope`: the sortable ids' prefix). */
export function LayoutDnd({ scope = "", children }: { scope?: string; children: ReactNode }) {
  const sensors = useSensors(
    // A few pixels first: a click on a button is not a drag.
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (over) updateToolLayout((layout) => dragOverLayout(layout, String(active.id), String(over.id), scope));
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over) updateToolLayout((layout) => dragEndLayout(layout, String(active.id), String(over.id), scope));
  };
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisions}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      accessibility={{
        screenReaderInstructions: { draggable: "To pick up a button, press Space or Enter. Use the arrow keys to move it, Space or Enter to drop it, Esc to cancel." },
      }}
    >
      {children}
    </DndContext>
  );
}

/** One surface's buttons while rearranging: sortable, and a drop target when empty. */
export function SortableSurface({ surface, ids, children }: { surface: Surface; ids: string[]; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: surfaceDropId(surface) });
  const vertical = surface === "rail";
  return (
    <SortableContext items={ids} strategy={vertical ? rectSortingStrategy : horizontalListSortingStrategy}>
      <div
        ref={setNodeRef}
        data-testid={`rearrange-${surface}`}
        className={cx(
          "flex-1 items-center gap-1 rounded-sm",
          // The rail's two columns, as it shows them (founder 2026-12-30).
          vertical ? "grid min-h-24 w-full grid-cols-1 content-start justify-items-center py-1 md:col-span-2 md:grid-cols-2 low:col-span-3 low:grid-cols-3" : "flex h-full min-w-24 flex-row px-1",
          isOver && "bg-surface-3",
        )}
      >
        {children}
      </div>
    </SortableContext>
  );
}

/** Hides `id` (removes a separator), with an Undo toast. */
export function hideLayoutItem(id: string, label: string): void {
  if (id === ALWAYS_SHOWN) return;
  const before = toolLayoutStore.getState().layout;
  updateToolLayout((layout) => (isSeparator(id) ? removeSeparator(layout, id) : setHidden(layout, id, true)));
  if (toolLayoutStore.getState().layout === before) return;
  toast({
    title: isSeparator(id) ? "Separator removed" : `${label} hidden`,
    description: isSeparator(id) ? undefined : "Show it again in Manage tools.",
    action: { label: "Undo", onAction: () => toolLayoutStore.setState({ layout: before }) },
  });
}

/** One button while rearranging: the button itself is inert; the frame around it is what moves. */
export function SortableTool({ id, label, orientation, children }: { id: string; label: string; orientation: "horizontal" | "vertical"; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const vertical = orientation === "vertical";
  const separator = isSeparator(id);
  return (
    <div
      ref={setNodeRef}
      data-layout-id={id}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cx("group/arrange relative shrink-0", vertical && separator && "md:col-span-2 low:col-span-3", isDragging && "z-10 opacity-70")}
    >
      <div
        {...attributes}
        {...listeners}
        aria-label={`Move ${label}`}
        onKeyDown={(event) => {
          listeners?.onKeyDown?.(event);
          if (!event.defaultPrevented && (event.key === "Delete" || event.key === "Backspace")) {
            event.preventDefault();
            hideLayoutItem(id, label);
          }
        }}
        className={cx(
          "flex cursor-grab touch-none items-center justify-center rounded-sm border border-dashed border-strong bg-surface-2 focus-ring active:cursor-grabbing",
          vertical ? "flex-col" : "flex-row",
          separator && (vertical ? "h-3 w-8" : "h-7 w-3"),
        )}
      >
        {separator ? (
          <span aria-hidden="true" className={cx("bg-border-strong", vertical ? "h-px w-6" : "h-5 w-px")} />
        ) : (
          <div inert className="pointer-events-none flex items-center gap-0.5 [&>*]:flex">
            {children}
          </div>
        )}
      </div>
      {id === ALWAYS_SHOWN ? null : (
        <button
          type="button"
          aria-label={separator ? "Remove separator" : `Hide ${label}`}
          title={separator ? "Remove separator" : `Hide ${label}`}
          tabIndex={-1}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => hideLayoutItem(id, label)}
          className="absolute -right-1 -top-1 hidden size-3.5 items-center justify-center rounded-sm border border-strong bg-surface-1 text-muted hover:text-text group-hover/arrange:flex"
        >
          <X size={10} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/** Under the toolbar while rearranging: what to do, and the way out (Done or Esc). */
export function RearrangeBar() {
  const editing = useStore(toolLayoutStore, (s) => s.editing);
  const done = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!editing) return;
    done.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      // A drag in progress handles its own Esc (it cancels the drag).
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector("[aria-pressed='true'][aria-roledescription='sortable']")) return;
      stopRearranging();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editing]);
  if (!editing) return null;
  return (
    <div role="region" aria-label="Rearranging tools" className="flex items-center gap-2 border-b border-border bg-surface-3 px-3 py-1 text-ws-sm text-text">
      <span className="min-w-0 flex-1">Drag buttons to reorder them or to move them between the toolbar and the tool rail. Hover a button for × to hide it.</span>
      <Button size="sm" variant="ghost" onClick={openManageTools}>
        Manage…
      </Button>
      <Button size="sm" variant="ghost" onClick={resetWithUndo}>
        Reset to default
      </Button>
      <Button ref={done} size="sm" variant="primary" onClick={stopRearranging}>
        Done
      </Button>
    </div>
  );
}

/** Puts the default layout back, with an Undo toast. */
export function resetWithUndo(): void {
  const before = toolLayoutStore.getState().layout;
  resetToolLayout();
  if (toolLayoutStore.getState().layout === before) return;
  toast({ title: "Tools reset to the default layout", action: { label: "Undo", onAction: () => toolLayoutStore.setState({ layout: before }) } });
}

/** Right-click on the toolbar or the rail: hide the button there, rearrange, customize. */
export function ToolsContextMenu({ children, className, describe }: { children: ReactNode; className?: string; describe: (id: string) => string | null }) {
  const [target, setTarget] = useState<{ id: string; label: string } | null>(null);
  return (
    <ContextMenu>
      <ContextMenuTrigger
        asChild
        tabIndex={-1}
        onContextMenu={(event) => {
          const id = (event.target as Element | null)?.closest?.("[data-layout-id]")?.getAttribute("data-layout-id") ?? null;
          const label = id ? describe(id) : null;
          setTarget(id && label && id !== ALWAYS_SHOWN ? { id, label } : null);
        }}
      >
        <div className={className}>{children}</div>
      </ContextMenuTrigger>
      <ContextMenuContent aria-label="Tools">
        {target ? (
          <>
            <ContextMenuItem onSelect={() => hideLayoutItem(target.id, target.label)}>Hide {target.label}</ContextMenuItem>
            <ContextMenuItem onSelect={() => updateToolLayout((l) => switchSurface(l, target.id))}>
              {surfaceOf(toolLayoutStore.getState().layout, target.id) === "rail" ? "Move to the toolbar" : "Move to the tools on the right"}
            </ContextMenuItem>
            <ContextMenuSeparator />
          </>
        ) : null}
        <ContextMenuItem onSelect={startRearranging}>Rearrange tools</ContextMenuItem>
        <ContextMenuItem onSelect={openManageTools}>Manage tools…</ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={resetWithUndo}>Reset tools to default</ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
