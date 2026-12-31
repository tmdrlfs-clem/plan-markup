"use client";

// The Document toolbar's commands, one item each (customizable tools, founder
// 2026-11-24): any of them may sit on the toolbar or on the rail, so each
// renders at the size of the surface it is on.

import { Toolbar as ToolbarPrimitive } from "radix-ui";
import {
  ClipboardPaste,
  Copy,
  FileSpreadsheet,
  FilePlus,
  FolderOpen,
  Paintbrush,
  Maximize,
  MoveHorizontal,
  Printer,
  Redo2,
  RotateCcw,
  RotateCw,
  Save,
  Scissors,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useStore } from "zustand";

import type { IconButtonSize } from "@/components/ui/icon-button";
import { FlattenIcon, RemoveColourIcon, UnflattenIcon } from "@/components/ui/extra-icons";
import { ToggleButton } from "@/components/ui/toggle-button";
import { ToolbarButton } from "@/components/ui/toolbar";
import { downloadMarkupSummary, copyFormat, dropFormat, formatPainter, markupsOf, activeUndoLabels, editorStore, hasClipboard, redoActive, undoActive, useSelectionState } from "@/features/editor";
import { changeDrawingColour, openFlatten, openPrint, unflatten } from "@/features/export";
import { saveDrawing } from "@/features/export/file-save";
import { hasDocument, viewerCommands, viewerStore, type SelectionCommand, type ViewerCommand } from "@/features/viewer";

import { openNewDocument } from "./new-document-dialog";

export const NO_DRAWING = "Open a drawing first";

/** What some commands need from the workspace. */
export interface CommandEnv {
  onOpen: () => void;
  author: string;
}

interface Props {
  size: IconButtonSize;
  env: CommandEnv;
}

function Needs({ label, icon, shortcut, size }: { label: string; icon: LucideIcon; shortcut?: string; size: IconButtonSize }) {
  return <ToolbarButton label={label} icon={icon} shortcut={shortcut} size={size} disabled disabledReason={NO_DRAWING} />;
}

/** A view command: enabled while a drawing is shown. */
function ViewButton({ label, icon, shortcut, command, size }: { label: string; icon: LucideIcon; shortcut?: string; command: ViewerCommand; size: IconButtonSize }) {
  const open = useStore(viewerStore, hasDocument);
  if (!open) return <Needs label={label} icon={icon} shortcut={shortcut} size={size} />;
  return <ToolbarButton label={label} icon={icon} shortcut={shortcut} size={size} onClick={() => viewerCommands[command]()} />;
}

/** Story 8.3: Print… opens the print dialog while a drawing is shown. */
function PrintButton({ size }: Props) {
  const open = useStore(viewerStore, hasDocument);
  if (!open) return <Needs label="Print…" icon={Printer} shortcut="Ctrl+P" size={size} />;
  return <ToolbarButton label="Print…" icon={Printer} shortcut="Ctrl+P" size={size} onClick={openPrint} />;
}

/** A command on the whole drawing (Flatten, Unflatten, Remove colour): enabled while one is shown. */
function DrawingButton({ size, label, icon, shortcut, tooltip, run }: { size: IconButtonSize; label: string; icon: LucideIcon; shortcut?: string; tooltip?: string; run: () => void }) {
  const open = useStore(viewerStore, hasDocument);
  if (!open) return <Needs label={label} icon={icon} shortcut={shortcut} size={size} />;
  return <ToolbarButton label={label} tooltip={tooltip} icon={icon} shortcut={shortcut} size={size} onClick={run} />;
}

/** Undo / Redo: the active drawing's next step, named in the tooltip. */
function UndoButton({ size, redo = false }: Props & { redo?: boolean }) {
  const tabId = useStore(viewerStore, (s) => s.tabId);
  const open = useStore(viewerStore, hasDocument);
  const step = useStore(editorStore, (s) => activeUndoLabels(s, tabId)[redo ? "redo" : "undo"]);
  const name = redo ? "Redo" : "Undo";
  const icon = redo ? Redo2 : Undo2;
  const shortcut = redo ? "Ctrl+Y" : "Ctrl+Z";
  if (!open) return <Needs label={name} icon={icon} shortcut={shortcut} size={size} />;
  return (
    <ToolbarButton
      label={step ? `${name} ${step}` : name}
      icon={icon}
      shortcut={shortcut}
      size={size}
      disabled={!step}
      disabledReason={redo ? "Nothing to redo" : "Nothing to undo"}
      onClick={() => {
        if (redo) redoActive();
        else undoActive();
        viewerCommands.focusCanvas();
      }}
    />
  );
}

/** Cut, Copy, Paste, Delete: the shown page's selection (as Edit and the markup menu). */
function ClipboardButton({ size, label, icon, shortcut, command }: Props & { label: string; icon: LucideIcon; shortcut: string; command: SelectionCommand }) {
  const documentId = useStore(viewerStore, (s) => (hasDocument(s) ? s.documentId : null));
  const pageIndex = useStore(viewerStore, (s) => s.pageIndex);
  const s = useSelectionState(documentId, pageIndex);
  if (!documentId) return <Needs label={label} icon={icon} shortcut={shortcut} size={size} />;
  const enabled = command === "copy" ? s.selected > 0 : command === "paste" ? hasClipboard() : s.editable > 0;
  return (
    <ToolbarButton
      label={label}
      icon={icon}
      shortcut={shortcut}
      size={size}
      disabled={!enabled}
      disabledReason={command === "paste" ? "Copy a markup first" : "Select a markup first"}
      onClick={() => {
        viewerCommands.selection(command);
        viewerCommands.focusCanvas();
      }}
    />
  );
}

/** The format painter (as Properties' Copy format): one markup's format, applied by the next click on a markup. */
function FormatPainterButton({ size }: Props) {
  const documentId = useStore(viewerStore, (s) => (hasDocument(s) ? s.documentId : null));
  const painting = useStore(formatPainter, (s) => s.format !== null);
  const source = useStore(editorStore, (s) => {
    const ids = s.selection.ids;
    if (!documentId || ids.length === 0) return null;
    const chosen = new Set(ids);
    const selected = markupsOf(s, documentId).filter((m) => chosen.has(m.id));
    // One markup, or one group's (its first member).
    return selected.length === 1 || (selected.length > 0 && selected.every((m) => m.groupId && m.groupId === selected[0].groupId)) ? selected[0] : null;
  });
  if (!documentId) return <Needs label="Format painter" icon={Paintbrush} size={size} />;
  // A toolbar item: the toolbar's arrows reach it (one tab stop for the toolbar).
  return (
    <ToolbarPrimitive.Button asChild>
      <ToggleButton
        label="Format painter"
        tooltip={painting ? "Click a markup to apply the format (Esc cancels)" : "Copy the selected markup's format, then click a markup to apply it"}
        icon={Paintbrush}
        size={size}
        pressed={painting}
        look="fill"
        disabled={!source && !painting}
        disabledReason="Select one markup first"
        onPressedChange={() => {
          if (painting) dropFormat();
          else if (source) copyFormat(source);
          viewerCommands.focusCanvas();
        }}
      />
    </ToolbarPrimitive.Button>
  );
}

/** Summary: the drawing's markups, as the Markups list shows them, downloaded as a CSV file. */
function SummaryButton({ size, env }: Props) {
  const open = useStore(viewerStore, hasDocument);
  if (!open) return <Needs label="Markup summary (CSV)" icon={FileSpreadsheet} size={size} />;
  return <ToolbarButton label="Markup summary (CSV)" icon={FileSpreadsheet} size={size} onClick={() => downloadMarkupSummary(env.author)} />;
}

export interface CommandItem {
  label: string;
  icon: LucideIcon;
  render: (props: Props) => ReactNode;
}

const view = (label: string, icon: LucideIcon, command: ViewerCommand, shortcut?: string): CommandItem => ({
  label,
  icon,
  render: ({ size }) => <ViewButton label={label} icon={icon} shortcut={shortcut} command={command} size={size} />,
});
const clip = (label: string, icon: LucideIcon, shortcut: string, command: SelectionCommand): CommandItem => ({
  label,
  icon,
  render: (props) => <ClipboardButton {...props} label={label} icon={icon} shortcut={shortcut} command={command} />,
});

/** The commands by layout id (tool-layout.ts). */
export const COMMAND_ITEMS: Readonly<Record<string, CommandItem>> = {
  new: { label: "New…", icon: FilePlus, render: ({ size }) => <ToolbarButton label="New…" icon={FilePlus} size={size} onClick={openNewDocument} /> },
  open: { label: "Open…", icon: FolderOpen, render: ({ size, env }) => <ToolbarButton label="Open…" icon={FolderOpen} shortcut="Ctrl+O" size={size} onClick={env.onOpen} /> },
  // Save (2026-11-24): the markups into the PDF file (they go to Plan Markup as they change anyway).
  save: { label: "Save", icon: Save, render: ({ size }) => <ToolbarButton label="Save" icon={Save} shortcut="Ctrl+S" size={size} onClick={() => void saveDrawing()} /> },
  print: { label: "Print…", icon: Printer, render: (props) => <PrintButton {...props} /> },
  undo: { label: "Undo", icon: Undo2, render: (props) => <UndoButton {...props} /> },
  redo: { label: "Redo", icon: Redo2, render: (props) => <UndoButton {...props} redo /> },
  cut: clip("Cut", Scissors, "Ctrl+X", "cut"),
  copy: clip("Copy", Copy, "Ctrl+C", "copy"),
  paste: clip("Paste", ClipboardPaste, "Ctrl+V", "paste"),
  delete: clip("Delete", Trash2, "Del", "delete"),
  "format-painter": { label: "Format painter", icon: Paintbrush, render: (props) => <FormatPainterButton {...props} /> },
  // Founder 2026-12-30: on the toolbar too.
  flatten: { label: "Flatten…", icon: FlattenIcon, render: ({ size }) => <DrawingButton label="Flatten…" tooltip="Flatten: draw the markups into the drawing" icon={FlattenIcon} shortcut="Ctrl+Shift+M" size={size} run={openFlatten} /> },
  unflatten: { label: "Unflatten", icon: UnflattenIcon, render: ({ size }) => <DrawingButton label="Unflatten" tooltip="Unflatten: make the flattened markups editable again" icon={UnflattenIcon} size={size} run={() => void unflatten()} /> },
  "remove-colour": {
    label: "Remove colour",
    icon: RemoveColourIcon,
    render: ({ size }) => <DrawingButton label="Remove colour" tooltip="Remove colour: the whole drawing in black and grey. Again: the colour is back" icon={RemoveColourIcon} size={size} run={() => void changeDrawingColour("toggle")} />,
  },
  summary: { label: "Markup summary (CSV)", icon: FileSpreadsheet, render: (props) => <SummaryButton {...props} /> },
  "zoom-out": view("Zoom out", ZoomOut, "zoomOut", "-"),
  "zoom-in": view("Zoom in", ZoomIn, "zoomIn", "+"),
  "fit-page": view("Fit page", Maximize, "fitPage", "Ctrl+9"),
  "fit-width": view("Fit width", MoveHorizontal, "fitWidth", "Ctrl+0"),
  "rotate-ccw": view("Rotate view counter-clockwise", RotateCcw, "rotateCounterClockwise"),
  "rotate-cw": view("Rotate view clockwise", RotateCw, "rotateClockwise"),
};
