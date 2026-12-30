"use client";

import {
  Angle,
  Camera,
  Crop,
  SquareDashedMousePointer,
  Link2,
  Paperclip,
  ArrowUpRight,
  Circle,
  Cloud,
  CloudCog,
  Diameter,
  Eraser,
  Hand,
  Hash,
  Hexagon,
  Highlighter,
  ImagePlus,
  MessageSquareText,
  MousePointer2,
  Octagon,
  PaintBucket,
  Pen,
  Pentagon,
  Radius,
  Route,
  Ruler,
  RulerDimensionLine,
  Slash,
  Spline,
  Square,
  SquareDashed,
  Stamp,
  FileBadge,
  TableProperties,
  StickyNote,
  Strikethrough,
  Type,
  TextCursorInput,
  TextSelect,
  type LucideIcon,
  TypeOutline,
  Underline,
  ZoomIn,
} from "lucide-react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { Toolbar as ToolbarPrimitive } from "radix-ui";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

import { Button } from "@/components/ui/button";
import { ArcIcon, TextCloudIcon, InsertTextIcon, ReplaceTextIcon, SprinklerHeadIcon, SquigglyIcon, TextHighlightIcon } from "@/components/ui/extra-icons";
import { Toolbar, ToolbarSeparator, ToolbarToggleGroup, ToolbarToggleItem } from "@/components/ui/toolbar";
import { listSprinklerWays, pickAttachmentFile, pickImageFile } from "@/features/editor";
import { hasDocument, isTextMarkTool, pickTool, viewerStore, type ViewerTool } from "@/features/viewer";

import { COMMAND_ITEMS, NO_DRAWING, type CommandEnv } from "./command-items";
import { useLayout } from "./layout-context";
import { LayoutDnd, SortableSurface, SortableTool } from "./rearrange-tools";
import { SURFACES, isSeparator, shownItems, type Surface } from "./tool-layout";
import { openManageTools, toolLayoutStore } from "./tool-layout-store";

interface Tool {
  id: string;
  label: string;
  icon: LucideIcon;
  /** None for tools without a default key (Story 4.9, D5: Angle, Radius, Diameter). */
  shortcut?: string;
}

/**
 * Tools that work today: Select and Pan (Story 3.2), and Length (snapping from
 * Story 4.1, measuring from Story 4.5). The others arrive with the editor.
 */
const LIVE_TOOLS: ReadonlySet<string> = new Set<ViewerTool>(["select", "pan", "zoom", "snapshot", "capture", "selectarea", "length", "polylength", "area", "count", "angle", "radius", "diameter", "fill", "line", "arrow", "polyline", "polygon", "arc", "rectangle", "ellipse", "cloud", "text", "callout", "typewriter", "note", "cloudplus", "pen", "highlight", "image", "dimension", "underline", "strikethrough", "texthighlight", "squiggly", "replacetext", "selecttext", "edittext", "inserttext", "textcloud", "link", "attachment", "whiteout", "whiteoutpolygon", "eraser", "revision", "legend"]);

export const NO_PAGE_TEXT = "This page is an image: it has no text to mark";
export const EDITOR_LATER = "Arrives with the markup editor";

/** The Sprinkler button's id (kept as it was: people's saved layouts hold it). */
const SPRINKLER_TOOLS = "sprinkler-zone";
/**
 * The tools, one button each (founder 2026-12-30: none shares a button with others, as several
 * did behind a menu); the layout puts them on the rail or the toolbar. They work with a drawing open.
 */
export const TOOLS: readonly Tool[] = [
  { id: "select", label: "Select", icon: MousePointer2, shortcut: "V" },
  { id: "pan", label: "Pan", icon: Hand, shortcut: "Shift+V" },
  // Click zooms in, Alt + click out; a drag zooms to the box (Alt + drag out).
  { id: "zoom", label: "Zoom", icon: ZoomIn, shortcut: "Z" },
  // Drag a box: the sheet and its markups there go to the clipboard as an image.
  { id: "snapshot", label: "Snapshot", icon: Camera },
  // Capture (2026-11-24): drag a box; the drawing's own lines and text there become markups on the clipboard.
  { id: "capture", label: "Capture", icon: Crop },
  // Select Area (2026-11-25): drag a box; that part of the sheet, vector, goes to the clipboard to paste and resize.
  { id: "selectarea", label: "Select Area", icon: SquareDashedMousePointer },
  { id: "rectangle", label: "Rectangle", icon: Square, shortcut: "R" },
  { id: "ellipse", label: "Ellipse", icon: Circle, shortcut: "E" },
  { id: "pen", label: "Pen", icon: Pen, shortcut: "P" },
  { id: "highlight", label: "Highlight", icon: Highlighter, shortcut: "H" },
  // Story 5.8: Image picks a file first (no key, D4).
  { id: "image", label: "Image", icon: ImagePlus },
  // A paperclip carrying a file (picked first, like Image).
  { id: "attachment", label: "File attachment", icon: Paperclip },
  { id: "stamp", label: "Stamp", icon: Stamp, shortcut: "S" },
  // Story 7.7: no key (D).
  { id: "revision", label: "Revision stamp", icon: FileBadge },
  // Story 7.8: no key (D).
  { id: "legend", label: "Legend", icon: TableProperties },
  // Its tools are in the left panel; the button opens it (until 2026-12-30 it did nothing).
  { id: SPRINKLER_TOOLS, label: "Sprinkler tools", icon: SprinklerHeadIcon },
  { id: "length", label: "Length", icon: Ruler, shortcut: "Shift+Alt+L" },
  { id: "polylength", label: "Polylength", icon: Route, shortcut: "Shift+Alt+Q" },
  { id: "area", label: "Area", icon: Pentagon, shortcut: "Shift+Alt+A" },
  { id: "count", label: "Count", icon: Hash, shortcut: "Shift+Alt+C" },
  // Story 4.9, D5: no keys.
  { id: "angle", label: "Angle", icon: Angle },
  { id: "radius", label: "Radius", icon: Radius },
  { id: "diameter", label: "Diameter", icon: Diameter },
  { id: "fill", label: "Dynamic fill", icon: PaintBucket, shortcut: "J" },
  { id: "line", label: "Line", icon: Slash, shortcut: "L" },
  { id: "arrow", label: "Arrow", icon: ArrowUpRight, shortcut: "A" },
  { id: "polyline", label: "Polyline", icon: Spline, shortcut: "Shift+N" },
  { id: "polygon", label: "Polygon", icon: Hexagon, shortcut: "Shift+P" },
  { id: "arc", label: "Arc", icon: ArcIcon },
  { id: "dimension", label: "Dimension", icon: RulerDimensionLine },
  { id: "cloud", label: "Cloud", icon: Cloud, shortcut: "C" },
  { id: "cloudplus", label: "Cloud+", icon: CloudCog, shortcut: "K" },
  { id: "text", label: "Text box", icon: Type, shortcut: "T" },
  { id: "callout", label: "Callout", icon: MessageSquareText, shortcut: "Q" },
  { id: "typewriter", label: "Typewriter", icon: TypeOutline },
  { id: "note", label: "Note", icon: StickyNote },
  { id: "textcloud", label: "Text box (cloud border)", icon: TextCloudIcon },
  { id: "inserttext", label: "Insert text", icon: InsertTextIcon },
  // A box that opens a web or mail address.
  { id: "link", label: "Link", icon: Link2 },
  // Story 5.9: on the words of the PDF.
  { id: "underline", label: "Underline", icon: Underline },
  { id: "strikethrough", label: "Strikethrough", icon: Strikethrough },
  { id: "texthighlight", label: "Text highlight", icon: TextHighlightIcon },
  { id: "squiggly", label: "Squiggly underline", icon: SquigglyIcon },
  { id: "replacetext", label: "Replace text", icon: ReplaceTextIcon },
  { id: "selecttext", label: "Select text", icon: TextSelect },
  { id: "edittext", label: "Edit text", icon: TextCursorInput },
  // Story 5.11 (D4: Shift+W White-out; the others have no key).
  { id: "whiteout", label: "White-out", icon: SquareDashed, shortcut: "Shift+W" },
  { id: "whiteoutpolygon", label: "White-out polygon", icon: Octagon },
  { id: "eraser", label: "Eraser", icon: Eraser },
];
const TOOL_BY_ID: ReadonlyMap<string, Tool> = new Map(TOOLS.map((t) => [t.id, t]));

/**
 * Founder 2026-12-30: the rail in two columns, a separator across both. Below 768 px (a phone) it is
 * the one column it was. Its buttons are the toolbar's size: every tool has one, and they should all
 * be on the screen.
 */
const RAIL_GRID = "grid grid-cols-1 justify-items-center gap-0.5 md:grid-cols-2 md:justify-center low:grid-cols-3";
const RAIL_CELL = "flex";
const RAIL_SEPARATOR = "my-1 justify-self-stretch md:col-span-2 md:mx-0 low:col-span-3";

type Orientation = "horizontal" | "vertical";
const SIZE = "sm";

/** The Image and File attachment pickers (hidden inputs owned by the rail, wherever their buttons are). */
const pickers: { image: HTMLInputElement | null; file: HTMLInputElement | null } = { image: null, file: null };

/** A run of tool buttons (the tools not yet live are disabled); Image (Story 5.8) and File attachment ask for their file first. */
function ToolGroup({ label, tools, open, active, orientation = "vertical" }: { label: string; tools: readonly Tool[]; open: boolean; active: ViewerTool; orientation?: Orientation }) {
  const openLeftPanel = useLayout((s) => s.openLeftPanel);
  // Story 5.9: an image-only page has no text to mark.
  const imageOnly = useStore(viewerStore, (s) => s.content?.imageOnly === true);
  return (
    <ToolbarToggleGroup
      type="single"
      aria-label={label}
      // On the rail its buttons are cells of the rail's own grid: a run of tools leaves no hole before or after it.
      style={orientation === "vertical" ? { display: "contents" } : undefined}
      value={open && LIVE_TOOLS.has(active) ? active : ""}
      onValueChange={(value: string) => {
        // The active tool again ("") keeps it, as the plain tool: the Line tool may be drawing pipes.
        if (value === "") pickTool(active);
        else if (value === "image") pickers.image?.click();
        else if (value === "attachment") pickers.file?.click();
        else if (value === SPRINKLER_TOOLS) {
          // Founder 2026-12-30: it starts from the four ways of designing, also with the panel open.
          listSprinklerWays();
          openLeftPanel("sprinkler");
        } else if (LIVE_TOOLS.has(value)) pickTool(value as ViewerTool);
      }}
    >
      {tools.map((tool) => {
        const noText = imageOnly && isTextMarkTool(tool.id as ViewerTool);
        return (
        // `contents`: no box of its own; the right-click menu finds the tool by its id.
        <div key={tool.id} className={orientation === "vertical" ? RAIL_CELL : "contents"} data-layout-id={tool.id}>
          <ToolbarToggleItem
            value={tool.id}
            label={tool.label}
            icon={tool.icon}
            shortcut={tool.shortcut}
            size={SIZE}
            look="fill"
            disabled={!open || noText || !(LIVE_TOOLS.has(tool.id) || tool.id === SPRINKLER_TOOLS)}
            disabledReason={!open ? NO_DRAWING : noText ? NO_PAGE_TEXT : EDITOR_LATER}
          />
        </div>
        );
      })}
    </ToolbarToggleGroup>
  );
}

/** A layout item's name and icon (Manage tools, the context menu, rearranging). */
export function layoutItemInfo(id: string): { label: string; icon: LucideIcon } | null {
  const command = COMMAND_ITEMS[id];
  if (command) return { label: command.label, icon: command.icon };
  const tool = TOOL_BY_ID.get(id);
  return tool ? { label: tool.label, icon: tool.icon } : null;
}

/** Renders one layout item at the size of its surface. */
function useRenderItem(surface: Surface, env: CommandEnv): { ids: string[]; renderOne: (id: string) => ReactNode; open: boolean; active: ViewerTool } {
  const layout = useStore(toolLayoutStore, (s) => s.layout);
  const editing = useStore(toolLayoutStore, (s) => s.editing);
  const open = useStore(viewerStore, hasDocument);
  const active = useStore(viewerStore, (s) => s.tool);
  const orientation: Orientation = surface === "rail" ? "vertical" : "horizontal";
  const ids = shownItems(layout, surface, editing);
  const renderOne = (id: string): ReactNode => {
    if (isSeparator(id)) return <ToolbarSeparator className={orientation === "vertical" ? RAIL_SEPARATOR : undefined} />;
    const command = COMMAND_ITEMS[id];
    if (command) return orientation === "vertical" ? <span className={RAIL_CELL}>{command.render({ size: SIZE, env })}</span> : command.render({ size: SIZE, env });
    const tool = TOOL_BY_ID.get(id);
    return tool ? <ToolGroup label={tool.label} tools={[tool]} open={open} active={active} orientation={orientation} /> : null;
  };
  return { ids, renderOne, open, active };
}

/**
 * Where each surface's buttons go while rearranging. The drag context lives only
 * while rearranging (RearrangeSurfaces), so its buttons are portalled into place.
 */
const arrangeTargets = createStore<Record<Surface, HTMLElement | null>>(() => ({ toolbar: null, rail: null }));

/** The buttons a surface shows, from the layout: runs of tools share a toggle group, as before. */
export function LayoutSurface({ surface, env }: { surface: Surface; env: CommandEnv }) {
  const editing = useStore(toolLayoutStore, (s) => s.editing);
  const { ids, renderOne, open, active } = useRenderItem(surface, env);
  const orientation: Orientation = surface === "rail" ? "vertical" : "horizontal";

  if (editing) {
    return (
      <div
        className="contents"
        ref={(el) => {
          if (arrangeTargets.getState()[surface] !== el) arrangeTargets.setState({ [surface]: el });
        }}
      />
    );
  }

  const out: ReactNode[] = [];
  let run: Tool[] = [];
  const flush = () => {
    if (run.length === 0) return;
    out.push(<ToolGroup key={run[0].id} label={run.length === 1 ? run[0].label : "Tools"} tools={run} open={open} active={active} orientation={orientation} />);
    run = [];
  };
  for (const id of ids) {
    const tool = TOOL_BY_ID.get(id);
    if (tool) {
      run.push(tool);
      continue;
    }
    flush();
    out.push(
      <div key={id} className="contents" data-layout-id={id}>
        {renderOne(id)}
      </div>,
    );
  }
  flush();
  return <>{out}</>;
}

/**
 * The right-hand tool rail: two columns, 64 px (three in a low window; one, 44 px, on a phone);
 * every tool needs an open drawing. It scrolls when the window is lower still; Manage stays at its foot.
 */
export function ToolRail({ onOpen = () => undefined, author = "" }: { onOpen?: () => void; author?: string }) {
  return (
    <div className="flex h-full flex-col">
      <Toolbar aria-label="Drawing tools" orientation="vertical" className="min-h-0 w-full flex-1 overflow-y-auto px-0.5 [scrollbar-width:none]">
        <div className={RAIL_GRID}>
          <LayoutSurface surface="rail" env={{ onOpen, author }} />
        </div>
        {/* Story 5.8: the Image tool's file (PNG or JPEG; checked and decoded by the editor). */}
        <input
          ref={(el) => {
            pickers.image = el;
          }}
          type="file"
          accept="image/png,image/jpeg"
          aria-label="Image file"
          data-testid="image-file-input"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void pickImageFile(file);
          }}
        />
        {/* File attachment: any file up to 5 MB. */}
        <input
          ref={(el) => {
            pickers.file = el;
          }}
          type="file"
          aria-label="Attachment file"
          data-testid="attachment-file-input"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void pickAttachmentFile(file);
          }}
        />
      </Toolbar>
      {/* Founder 2026-12-30: which tools show is chosen in a popup, opened here. */}
      <div className="flex shrink-0 justify-center border-t border-border py-1">
        <Button size="sm" variant="ghost" aria-label="Manage tools" title="Choose which tools show" className="px-1 text-ws-sm" onClick={openManageTools}>
          Manage
        </Button>
      </div>
    </div>
  );
}

const INERT_ENV: CommandEnv = { onOpen: () => undefined, author: "" };

function ArrangeSurface({ surface }: { surface: Surface }) {
  const { ids, renderOne } = useRenderItem(surface, INERT_ENV);
  const orientation: Orientation = surface === "rail" ? "vertical" : "horizontal";
  // The (inert) buttons need a toolbar around them: the portal keeps this component's context, not the toolbar's.
  return (
    <ToolbarPrimitive.Root asChild orientation={orientation} aria-label={surface === "rail" ? "Tool rail buttons (rearranging)" : "Toolbar buttons (rearranging)"}>
      <div className="contents">
        <SortableSurface surface={surface} ids={ids}>
          {ids.map((id) => (
            <SortableTool key={id} id={id} orientation={orientation} label={isSeparator(id) ? "Separator" : (layoutItemInfo(id)?.label ?? id)}>
              {renderOne(id)}
            </SortableTool>
          ))}
        </SortableSurface>
      </div>
    </ToolbarPrimitive.Root>
  );
}

/** While rearranging: one drag context for both surfaces, their sortable buttons portalled into place. Mounted once. */
export function RearrangeSurfaces() {
  const editing = useStore(toolLayoutStore, (s) => s.editing);
  const targets = useStore(arrangeTargets);
  if (!editing) return null;
  return (
    <LayoutDnd>
      {SURFACES.map((surface) => {
        const target = targets[surface];
        return target ? createPortal(<ArrangeSurface surface={surface} />, target, surface) : null;
      })}
    </LayoutDnd>
  );
}

