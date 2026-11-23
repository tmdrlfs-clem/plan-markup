"use client";

// Customize tools (founder 2026-11-24): every toolbar and rail button with a
// show / hide box, in its order. Drag a row (or use its arrow buttons) to move
// it, move it to the other surface, show or hide the tools inside a shared
// slot one by one, add or remove separators. Changes apply at once.

import { useSortable, SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useDroppable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowLeftRight, ArrowUp, GripVertical, Minus, X } from "lucide-react";
import { useStore } from "zustand";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { cx } from "@/components/ui/cx";
import { Dialog, DialogFooter, DialogPrimary } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";

import { LayoutDnd, resetWithUndo, surfaceDropId } from "./rearrange-tools";
import { ALWAYS_SHOWN, addSeparator, isSeparator, removeSeparator, setHidden, stepItem, switchSurface, type Surface, type ToolLayout } from "./tool-layout";
import { closeCustomizeTools, toolLayoutStore, updateToolLayout } from "./tool-layout-store";
import { layoutItemInfo } from "./tool-rail";

/** The rows' sortable ids are scoped: the dialog's drags never touch the buttons behind it. */
const SCOPE = "row:";
const SURFACE_NAMES: Record<Surface, string> = { toolbar: "Toolbar", rail: "Tool rail" };
const OTHER: Record<Surface, string> = { toolbar: "Move to tool rail", rail: "Move to toolbar" };

export function CustomizeToolsDialog() {
  const open = useStore(toolLayoutStore, (s) => s.customizing);
  const layout = useStore(toolLayoutStore, (s) => s.layout);
  if (!open) return null;
  return (
    <Dialog
      open
      onOpenChange={(o) => (o ? undefined : closeCustomizeTools())}
      title="Customize tools"
      description="Choose the buttons the toolbar and the tool rail show, and their order. Drag a row, or use its arrows. Hidden tools keep their keyboard shortcuts."
      size="lg"
      footer={
        <DialogFooter
          secondary={
            <Button variant="ghost" onClick={resetWithUndo}>
              Reset to default
            </Button>
          }
          primary={<DialogPrimary onClick={closeCustomizeTools}>Done</DialogPrimary>}
        />
      }
    >
      <LayoutDnd scope={SCOPE}>
        <div className="grid grid-cols-2 gap-3">
          <SurfaceList surface="toolbar" layout={layout} />
          <SurfaceList surface="rail" layout={layout} />
        </div>
      </LayoutDnd>
    </Dialog>
  );
}

function SurfaceList({ surface, layout }: { surface: Surface; layout: ToolLayout }) {
  const ids = layout[surface];
  const { setNodeRef, isOver } = useDroppable({ id: surfaceDropId(surface, SCOPE) });
  const headingId = `customize-${surface}`;
  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-1">
      <div className="flex items-center justify-between">
        <h3 id={headingId} className="text-ws-md font-semibold text-text">
          {SURFACE_NAMES[surface]}
        </h3>
        <Button size="sm" variant="ghost" onClick={() => updateToolLayout((l) => addSeparator(l, surface))}>
          <Minus size={14} aria-hidden="true" /> Add separator
        </Button>
      </div>
      <SortableContext items={ids.map((id) => SCOPE + id)} strategy={verticalListSortingStrategy}>
        <ul
          ref={setNodeRef}
          aria-label={`${SURFACE_NAMES[surface]} buttons`}
          className={cx("max-h-[55vh] min-h-24 overflow-y-auto rounded-sm border border-border bg-surface-1 p-1", isOver && "bg-surface-3")}
        >
          {ids.map((id, index) => (
            <Row key={id} id={id} surface={surface} layout={layout} first={index === 0} last={index === ids.length - 1} />
          ))}
          {ids.length === 0 ? <li className="px-2 py-3 text-ws-sm text-muted">Nothing here. Drag a row in.</li> : null}
        </ul>
      </SortableContext>
    </section>
  );
}

function Row({ id, surface, layout, first, last }: { id: string; surface: Surface; layout: ToolLayout; first: boolean; last: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: SCOPE + id });
  const separator = isSeparator(id);
  const info = separator ? null : layoutItemInfo(id);
  const label = separator ? "Separator" : (info?.label ?? id);
  const hidden = layout.hidden.includes(id);
  const Icon = info?.icon;
  return (
    <li
      ref={setNodeRef}
      data-row-id={id}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cx("rounded-sm", isDragging && "relative z-10 bg-surface-3 opacity-80")}
    >
      <div className="flex items-center gap-1 py-0.5 pr-1">
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Drag ${label}`}
          className="flex h-7 w-5 shrink-0 cursor-grab touch-none items-center justify-center rounded-sm text-muted focus-ring hover:text-text active:cursor-grabbing"
        >
          <GripVertical size={14} aria-hidden="true" />
        </button>
        {separator ? (
          <span className="flex min-w-0 flex-1 items-center gap-2 text-ws-sm text-muted">
            <span aria-hidden="true" className="h-px w-6 bg-border-strong" />
            Separator
          </span>
        ) : (
          <span className={cx("flex min-w-0 flex-1 items-center gap-1.5", hidden && "opacity-60")}>
            {Icon ? <Icon size={14} aria-hidden="true" className="shrink-0 text-muted" /> : null}
            <Checkbox
              label={label}
              className="min-w-0 [&>label]:truncate"
              checked={!hidden}
              disabled={id === ALWAYS_SHOWN}
              onCheckedChange={(checked) => updateToolLayout((l) => setHidden(l, id, checked !== true))}
            />
          </span>
        )}
        <IconButton label={`Move ${label} up`} icon={ArrowUp} size="xs" disabled={first} disabledReason="Already first" onClick={() => updateToolLayout((l) => stepItem(l, id, -1, false))} />
        <IconButton label={`Move ${label} down`} icon={ArrowDown} size="xs" disabled={last} disabledReason="Already last" onClick={() => updateToolLayout((l) => stepItem(l, id, 1, false))} />
        <IconButton label={`${OTHER[surface]}: ${label}`} icon={ArrowLeftRight} size="xs" onClick={() => updateToolLayout((l) => switchSurface(l, id))} />
        {separator ? <IconButton label="Remove separator" icon={X} size="xs" onClick={() => updateToolLayout((l) => removeSeparator(l, id))} /> : null}
      </div>
      {info?.tools ? (
        <ul aria-label={`${label} shown`} className="mb-1 ml-11 flex flex-col gap-0.5">
          {info.tools.map((tool) => (
            <li key={tool.id}>
              <Checkbox
                label={tool.label}
                className="[&>label]:text-ws-sm"
                checked={!layout.hidden.includes(tool.id)}
                onCheckedChange={(checked) => updateToolLayout((l) => setHidden(l, tool.id, checked !== true))}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}
