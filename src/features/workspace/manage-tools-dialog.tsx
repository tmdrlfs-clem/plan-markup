"use client";

// Manage tools (founder 2026-12-30; Customize tools until then, 2026-11-24): every tool of the
// toolbar and the tool rail in its group, with a box to show or hide it, and one for the whole
// group. A tool or a group's heading is dragged by its handle (or moved with the keyboard: Space
// picks it up, the arrows move it) within its bar or to the other one. Changes apply at once.

import { useSortable, SortableContext, rectSortingStrategy } from "@dnd-kit/sortable";
import { useDroppable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { FoldVertical, GripVertical, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { useStore } from "zustand";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { cx } from "@/components/ui/cx";
import { Dialog, DialogFooter, DialogPrimary } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";

import { LayoutDnd, resetWithUndo, surfaceDropId } from "./rearrange-tools";
import { ALWAYS_SHOWN, addSeparator, groupsOf, isSeparator, removeSeparator, setAllHidden, setHidden, type Surface, type ToolLayout } from "./tool-layout";
import { closeManageTools, toolLayoutStore, updateToolLayout } from "./tool-layout-store";
import { layoutItemInfo } from "./tool-rail";

/** The rows' sortable ids are scoped: the dialog's drags never touch the buttons behind it. */
const SCOPE = "row:";
const SURFACE_NAMES: Record<Surface, string> = { toolbar: "Toolbar, at the top", rail: "Tools, on the right" };

export function ManageToolsDialog() {
  const open = useStore(toolLayoutStore, (s) => s.managing);
  const layout = useStore(toolLayoutStore, (s) => s.layout);
  if (!open) return null;
  return (
    <Dialog
      open
      onOpenChange={(o) => (o ? undefined : closeManageTools())}
      title="Manage tools"
      description="Tick the tools to show. Drag a tool by its handle to move it, also from one side to the other. Hidden tools keep their keyboard shortcuts."
      size="xl"
      footer={
        <DialogFooter
          secondary={
            <Button variant="ghost" onClick={resetWithUndo}>
              Reset to default
            </Button>
          }
          primary={<DialogPrimary onClick={closeManageTools}>Done</DialogPrimary>}
        />
      }
    >
      <LayoutDnd scope={SCOPE}>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <SurfaceList surface="toolbar" layout={layout} />
          <SurfaceList surface="rail" layout={layout} />
        </div>
      </LayoutDnd>
    </Dialog>
  );
}

type Group = ReturnType<typeof groupsOf>[number];

function SurfaceList({ surface, layout }: { surface: Surface; layout: ToolLayout }) {
  const ids = layout[surface];
  const groups = groupsOf(layout, surface);
  const { setNodeRef, isOver } = useDroppable({ id: surfaceDropId(surface, SCOPE) });
  const headingId = `manage-${surface}`;
  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-1">
      <div className="flex items-center justify-between">
        <h3 id={headingId} className="text-ws-md font-semibold text-text">
          {SURFACE_NAMES[surface]}
        </h3>
        <Button size="sm" variant="ghost" onClick={() => updateToolLayout((l) => addSeparator(l, surface))}>
          <Plus size={14} aria-hidden="true" /> Add group
        </Button>
      </div>
      <SortableContext items={ids.map((id) => SCOPE + id)} strategy={rectSortingStrategy}>
        <ul
          ref={setNodeRef}
          aria-label={SURFACE_NAMES[surface]}
          className={cx("grid max-h-[60vh] min-h-24 grid-cols-2 content-start gap-x-2 overflow-y-auto rounded-sm border border-border bg-surface-1 px-1 pb-2", isOver && "bg-surface-3")}
        >
          {groups[0] && groups[0].separator === null ? (
            <li className="col-span-2 flex items-center pl-6 pt-2">
              <GroupSwitch group={groups[0]} layout={layout} />
            </li>
          ) : null}
          {ids.map((id) => {
            const group = isSeparator(id) ? groups.find((g) => g.separator === id) : undefined;
            return group ? <GroupRow key={id} id={id} group={group} layout={layout} /> : <ToolRow key={id} id={id} layout={layout} />;
          })}
          {ids.length === 0 ? <li className="col-span-2 px-2 py-3 text-ws-sm text-muted">Nothing here. Drag a tool in.</li> : null}
        </ul>
      </SortableContext>
    </section>
  );
}

/** A group's name, with a box for all of its tools: some shown makes it mixed, and a click then shows them all. */
function GroupSwitch({ group, layout }: { group: Group; layout: ToolLayout }) {
  const shown = group.ids.filter((id) => !layout.hidden.includes(id)).length;
  const all = shown === group.ids.length;
  return (
    <Checkbox
      label={group.name}
      aria-label={`All of ${group.name}`}
      className="min-w-0 [&>label]:truncate [&>label]:font-semibold"
      checked={all && shown > 0 ? true : shown > 0 ? "indeterminate" : false}
      disabled={group.ids.length === 0}
      onCheckedChange={() => updateToolLayout((l) => setAllHidden(l, group.ids, all))}
    />
  );
}

function SortableRow({ id, label, className, children }: { id: string; label: string; className?: string; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: SCOPE + id });
  return (
    <li
      ref={setNodeRef}
      data-row-id={id}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cx("flex min-w-0 items-center gap-1 rounded-sm", isDragging && "relative z-10 bg-surface-3 opacity-80", className)}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`Move ${label}`}
        className="flex h-7 w-5 shrink-0 cursor-grab touch-none items-center justify-center rounded-sm text-muted focus-ring hover:text-text active:cursor-grabbing"
      >
        <GripVertical size={14} aria-hidden="true" />
      </button>
      {children}
    </li>
  );
}

function GroupRow({ id, group, layout }: { id: string; group: Group; layout: ToolLayout }) {
  return (
    <SortableRow id={id} label={`the start of ${group.name}`} className="col-span-2 mt-2 border-t border-border pt-1">
      <span className="flex min-w-0 flex-1">
        <GroupSwitch group={group} layout={layout} />
      </span>
      <IconButton label={`Join ${group.name} to the group before it`} icon={FoldVertical} size="xs" onClick={() => updateToolLayout((l) => removeSeparator(l, id))} />
    </SortableRow>
  );
}

function ToolRow({ id, layout }: { id: string; layout: ToolLayout }) {
  const info = layoutItemInfo(id);
  const label = info?.label ?? id;
  const hidden = layout.hidden.includes(id);
  const Icon = info?.icon;
  return (
    <SortableRow id={id} label={label}>
      <span title={label} className="flex min-w-0 flex-1 items-center gap-1.5">
        <Checkbox
          label={label}
          className="min-w-0 flex-1 [&>label]:flex-1 [&>label]:truncate"
          checked={!hidden}
          disabled={id === ALWAYS_SHOWN}
          onCheckedChange={(checked) => updateToolLayout((l) => setHidden(l, id, checked !== true))}
        />
        {Icon ? <Icon size={16} aria-hidden="true" className={cx("mr-1 shrink-0", hidden ? "text-muted opacity-60" : "text-text")} /> : null}
      </span>
    </SortableRow>
  );
}
