"use client";

// The Tool Chest panel (Story 7.1, FR39, UX-DR19): the user's tool sets as
// collapsible groups in their order, with instant search over set and tool
// names. Create set adds one (named in place); each set renames (double-click
// or the pencil), moves up or down, and deletes after a confirmation that
// names its tool count. Story 7.2: each tool is a tile with its preview and
// name (a device shows its label). Story 7.3: a click arms the tile (placed at
// each click on the drawing until Esc), a drag places it once; a tile drawn at
// a scale is disabled on a page without one. Story 7.4: Import (import-btx-ui).
// Story 7.6: each set exports to our own file (tool-file); Import takes it back.
// Story 10.11 (FR44): the sets other admins published to the user's company
// come first, marked Company: their tools are used like any other, and the
// set only exports. A company admin publishes and withdraws their own sets.

import { useDeferredValue, useEffect, useState, type KeyboardEvent } from "react";
import { ArrowDown, ArrowUp, Building2, Download, Minus, Pencil, Plus, Trash2 } from "lucide-react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

import { AlertDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Collapsible } from "@/components/ui/collapsible";
import { cx } from "@/components/ui/cx";
import { fieldControlClasses } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { Slider } from "@/components/ui/slider";
import { toast } from "@/components/ui/toast-store";
import { pageIdOf } from "@/core/calibration/calibration";
import { NEEDS_SCALE, needsScale } from "@/core/tools/place";
import type { Tool } from "@/core/tools/tool";
import { MAX_TOOL_SET_NAME, deleteSetText, ownToolSets, searchToolSets, type ToolSet } from "@/core/tools/tool-set";
import { FirstUseTip } from "@/features/tips";
import { TOOL_DRAG_TYPE, setTool, viewerCommands, viewerStore } from "@/features/viewer";

import { createToolSet, deleteToolSet, listToolSets, moveToolSet, publishToolSet, renameToolSet } from "./actions";
import { resetStamps, setArmedStamp, setDraggedStamp, stampStore, type StampTool } from "./stamp-store";
import { ImportBtxButton } from "./import-btx-ui";
import { NAMED_FROM, TILE_SIZE, setTileSize, tileColumn, tileSizeStore } from "./tile-size";
import { ToolPreview, cachedToolImage, toolImageDataUrl } from "./tool-preview";
import { exportToolSet, exportedText, saveBlob } from "./tool-file";

export const EMPTY_TOOL_CHEST = "No tool sets yet";
export const NO_DRAWING_TO_PLACE = "Open a drawing to place tools";
export const UNREADABLE_TOOL = "This tool could not be read";
export const TOOL_CHEST_TIP = "Click a tool, then click the drawing to place it (it stays armed until Esc), or drag it onto the drawing. S arms the last tool again.";
const NEW_SET_NAME = "New tool set";

let blankImage: HTMLImageElement | null = null;
/** A transparent picture for a tile's drag (made once, so it has loaded by the next drag). */
function blankDragImage(): HTMLImageElement | null {
  if (typeof Image === "undefined") return null;
  if (!blankImage) {
    blankImage = new Image(1, 1);
    blankImage.src = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
  }
  return blankImage;
}

type ChestState = { status: "loading" | "ready" | "error"; sets: ToolSet[] };

/** The user's tool sets (loaded when the panel first shows). */
export const toolChestStore = createStore<ChestState>(() => ({ status: "loading", sets: [] }));

/** Story 10.11: whether the Publish control shows. Display only: the server checks the admin again. */
const publisherStore = createStore<{ canPublish: boolean }>(() => ({ canPublish: false }));

let loadSeq = 0;
let owner: string | null = null;

/** The signed-in user: another user's workspace never shows the previous user's sets. */
export function setToolChestOwner(userId: string, canPublish = false): void {
  if (publisherStore.getState().canPublish !== canPublish) publisherStore.setState({ canPublish });
  if (owner !== userId) {
    loadSeq++;
    toolChestStore.setState({ status: "loading", sets: [] });
    resetStamps();
  }
  owner = userId;
}

/** Loads the user's sets into the store. */
export function loadToolSets(): void {
  const seq = ++loadSeq;
  void listToolSets().then(
    (result) => {
      if (seq !== loadSeq) return;
      toolChestStore.setState(result.ok ? { status: "ready", sets: result.data } : { status: "error", sets: [] });
    },
    () => {
      if (seq === loadSeq) toolChestStore.setState({ status: "error", sets: [] });
    },
  );
}

function failed(message: string): void {
  toast({ title: message, variant: "warning" });
}

async function create(name: string): Promise<void> {
  const result = await createToolSet({ name }).catch(() => null);
  if (!result?.ok) return failed(result?.message ?? "The tool set could not be created. Try again.");
  toolChestStore.setState((s) => ({ sets: [...s.sets, result.data] }));
}

async function rename(set: ToolSet, name: string): Promise<void> {
  const trimmed = name.trim();
  if (trimmed === "" || trimmed === set.name) return;
  const before = toolChestStore.getState().sets;
  toolChestStore.setState({ sets: before.map((s) => (s.id === set.id ? { ...s, name: trimmed } : s)) });
  const result = await renameToolSet({ id: set.id, name: trimmed }).catch(() => null);
  if (!result?.ok) {
    toolChestStore.setState({ sets: before });
    failed(result?.message ?? "The tool set could not be renamed. Try again.");
  }
}

async function move(set: ToolSet, direction: -1 | 1): Promise<void> {
  const before = toolChestStore.getState().sets;
  const at = before.findIndex((s) => s.id === set.id);
  const to = at + direction;
  if (at < 0 || to < 0 || to >= before.length) return;
  const next = [...before];
  [next[at], next[to]] = [next[to], next[at]];
  toolChestStore.setState({ sets: next });
  const result = await moveToolSet({ id: set.id, direction }).catch(() => null);
  if (!result?.ok) {
    toolChestStore.setState({ sets: before });
    failed("The tool set could not be moved. Try again.");
  }
}

async function remove(set: ToolSet): Promise<void> {
  const before = toolChestStore.getState().sets;
  toolChestStore.setState({ sets: before.filter((s) => s.id !== set.id) });
  const result = await deleteToolSet({ id: set.id }).catch(() => null);
  if (!result?.ok) {
    toolChestStore.setState({ sets: before });
    failed("The tool set could not be deleted. Try again.");
  }
}

/** Story 10.11: shows `set` to the admin's company, or withdraws it. */
async function publish(set: ToolSet, published: boolean): Promise<void> {
  const result = await publishToolSet({ id: set.id, published }).catch(() => null);
  if (!result?.ok) {
    return failed(result?.message ?? (published ? "The tool set could not be published. Try again." : "The tool set could not be withdrawn. Try again."));
  }
  toolChestStore.setState((s) => ({
    sets: s.sets.map((x) => (x.id === set.id ? { ...x, company: published ? ("published" as const) : undefined } : x)),
  }));
  toast({
    title: published ? `“${set.name}” is now a company tool set` : `“${set.name}” is no longer a company tool set`,
    description: published
      ? `Everyone in ${result.data.companyName} can use it. Only you can change it.`
      : `People in ${result.data.companyName} no longer see it.`,
    variant: "success",
  });
}

function stampOf(tool: Tool, imageSrc: string | null, clipSrc: string | null): StampTool | null {
  return tool.content ? { id: tool.id, name: tool.name, content: tool.content, device: tool.device, imageSrc, clipSrc } : null;
}

/** Story 7.3: arms `tool` (its image read first) and gives the drawing the focus. */
async function arm(tool: Tool): Promise<void> {
  const imageSrc = tool.imageUrl ? await toolImageDataUrl(tool.imageUrl) : null;
  if (tool.imageUrl && !imageSrc) return failed(`“${tool.name}” could not load its image. Try again.`);
  // A Select Area part's PDF: without it the part is placed as its picture.
  const clipSrc = tool.clipUrl ? await toolImageDataUrl(tool.clipUrl) : null;
  const stamp = stampOf(tool, imageSrc, clipSrc);
  if (!stamp) return;
  setArmedStamp(stamp);
  setTool("stamp");
  viewerCommands.focusCanvas();
}

/** Why `tool` cannot be placed on the shown page; null when it can. */
function useDisabledReason(tool: Tool): string | null {
  const open = useStore(viewerStore, (s) => s.documentId !== null);
  const calibrated = useStore(viewerStore, (s) => (s.documentId ? s.calibrations[pageIdOf(s.documentId, s.pageIndex)] !== undefined : false));
  if (!tool.content) return UNREADABLE_TOOL;
  if (!open) return NO_DRAWING_TO_PLACE;
  if (needsScale(tool.content) && !calibrated) return NEEDS_SCALE;
  return null;
}

function ToolTile({ tool, size }: { tool: Tool; size: number }) {
  const reason = useDisabledReason(tool);
  const stamping = useStore(viewerStore, (s) => s.tool === "stamp");
  const mine = useStore(stampStore, (s) => s.armed?.id === tool.id && !s.heads);
  const armed = stamping && mine;
  // A Select Area part's PDF, loaded ahead so a drag places it vector too.
  useEffect(() => {
    if (tool.clipUrl) void toolImageDataUrl(tool.clipUrl);
  }, [tool.clipUrl]);
  const name = tool.device ? `${tool.name} (${tool.device.group}: ${tool.device.label})` : tool.name;
  return (
    <li className="flex min-w-0 justify-center">
      <button
        type="button"
        data-testid="tool"
        aria-pressed={armed}
        aria-disabled={reason !== null || undefined}
        aria-label={name}
        title={reason ? `${name} — ${reason}` : name}
        draggable={reason === null}
        onClick={() => {
          if (reason === null) void arm(tool);
        }}
        onPointerDown={() => void blankDragImage()}
        onDragStart={(e) => {
          const stamp = reason === null ? stampOf(tool, tool.imageUrl ? cachedToolImage(tool.imageUrl) : null, tool.clipUrl ? cachedToolImage(tool.clipUrl) : null) : null;
          if (!stamp) return e.preventDefault();
          e.dataTransfer.setData(TOOL_DRAG_TYPE, tool.id);
          e.dataTransfer.effectAllowed = "copy";
          // The drawing shows the tool's own ghost, held by its top-left corner, not the tile's picture.
          const blank = blankDragImage();
          if (blank) e.dataTransfer.setDragImage?.(blank, 0, 0);
          setDraggedStamp(stamp);
        }}
        onDragEnd={() => setDraggedStamp(null)}
        className={cx(
          "flex min-w-0 flex-col items-center gap-1 rounded-[2px] p-1 focus-ring",
          size >= NAMED_FROM && "w-full",
          reason === null ? "hover:bg-surface-2" : "cursor-not-allowed opacity-50",
          armed && "bg-surface-2 ring-2 ring-accent",
        )}
      >
        <ToolPreview content={tool.content} imageUrl={tool.imageUrl} size={size} />
        {size >= NAMED_FROM ? <span className="w-full truncate text-center text-ws-sm">{tool.name}</span> : null}
        {size >= NAMED_FROM && tool.device ? <span className="w-full truncate text-center text-ws-xs text-muted">{tool.device.label}</span> : null}
      </button>
    </li>
  );
}

/** A set's name being typed: Enter or leaving keeps it, Esc cancels. */
function NameField({ initial, label, onDone }: { initial: string; label: string; onDone: (name: string | null) => void }) {
  const [draft, setDraft] = useState(initial);
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      onDone(draft);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onDone(null);
    }
  };
  return (
    <input
      autoFocus
      aria-label={label}
      value={draft}
      maxLength={MAX_TOOL_SET_NAME}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.currentTarget.value)}
      onBlur={() => onDone(draft)}
      onKeyDown={onKeyDown}
      className={cx(fieldControlClasses("workspace", false), "min-w-0 flex-1")}
    />
  );
}

/** Story 7.4: an imported set joins the end of the Tool Chest. */
function addImportedSet(set: ToolSet): void {
  toolChestStore.setState((s) => ({ status: "ready", sets: [...s.sets.filter((x) => x.id !== set.id), set] }));
}

/** Story 7.6: saves `set` as a file; tools that could not be read are named. */
async function exportSet(set: ToolSet): Promise<void> {
  try {
    const done = await exportToolSet(set, { image: toolImageDataUrl, save: saveBlob });
    toast({
      title: exportedText(set.name, done.count),
      description: done.skipped.length > 0 ? `Left out (could not be read): ${done.skipped.join(", ")}` : undefined,
      variant: done.skipped.length > 0 ? "warning" : "success",
    });
  } catch {
    toast({ title: "The tool set could not be exported. Try again.", variant: "danger" });
  }
}

/** Founder 2026-12-30: how large the tools are shown, a slider under the sets as in Revu. */
function TileSizeBar() {
  const px = useStore(tileSizeStore, (s) => s.px);
  return (
    <div className="flex shrink-0 items-center gap-2 border-t border-border bg-surface-2 px-2 py-1" data-testid="tool-size">
      <IconButton size="xs" label="Smaller tools" icon={Minus} disabled={px <= TILE_SIZE.min} onClick={() => setTileSize(px - 2 * TILE_SIZE.step)} />
      <Slider aria-label="Tool size" valueText={`${px} px`} value={px} onValueChange={setTileSize} min={TILE_SIZE.min} max={TILE_SIZE.max} step={TILE_SIZE.step} />
      <IconButton size="xs" label="Larger tools" icon={Plus} disabled={px >= TILE_SIZE.max} onClick={() => setTileSize(px + 2 * TILE_SIZE.step)} />
    </div>
  );
}

function ImportButton() {
  return <ImportBtxButton onSet={addImportedSet} />;
}

export function ToolChestPanel() {
  const status = useStore(toolChestStore, (s) => s.status);
  const sets = useStore(toolChestStore, (s) => s.sets);
  const canPublish = useStore(publisherStore, (s) => s.canPublish);
  // The slider moves at once; the pictures (painted again at each size) follow.
  const size = useDeferredValue(useStore(tileSizeStore, (s) => s.px));
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<ToolSet | null>(null);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    if (toolChestStore.getState().status !== "ready") loadToolSets();
  }, []);

  const shown = searchToolSets(sets, query);
  const own = ownToolSets(sets);
  const searching = query.trim() !== "";

  const createField = creating ? (
    <div className="flex h-8 items-center px-2">
      <NameField
        initial={NEW_SET_NAME}
        label="New tool set name"
        onDone={(name) => {
          setCreating(false);
          if (name !== null && name.trim() !== "") void create(name.trim());
        }}
      />
    </div>
  ) : null;

  if (status === "loading") return <p className="p-3 text-ws-md text-muted">Loading tool sets…</p>;
  if (status === "error") {
    return (
      <div className="flex flex-col items-start gap-2 p-3 text-ws-md">
        <p>The tool sets could not be loaded.</p>
        <Button size="sm" onClick={loadToolSets}>
          Try again
        </Button>
      </div>
    );
  }
  if (sets.length === 0) {
    return (
      <div className="flex flex-col gap-2 p-3 text-ws-md" data-testid="tool-chest-empty">
        <p>{EMPTY_TOOL_CHEST}</p>
        <div className="flex flex-wrap gap-2">
          <ImportButton />
          <Button size="sm" variant="ghost" onClick={() => setCreating(true)}>
            <Plus size={14} aria-hidden="true" />
            Create set
          </Button>
        </div>
        {createField}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="tool-chest">
      <div className="flex flex-col gap-2 border-b border-border px-3 py-2">
        <FirstUseTip id="tool-chest">{TOOL_CHEST_TIP}</FirstUseTip>
        <input
          type="search"
          aria-label="Search tools"
          placeholder="Search tools"
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && query !== "") {
              e.stopPropagation();
              setQuery("");
            }
          }}
          className={fieldControlClasses("workspace", false)}
        />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" onClick={() => setCreating(true)}>
            <Plus size={14} aria-hidden="true" />
            Create set
          </Button>
          <ImportButton />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {searching && shown.length === 0 ? <p className="p-3 text-ws-md text-muted">No tools match “{query.trim()}”.</p> : null}
        {shown.map((set) => {
          const shared = set.company === "shared";
          const i = own.findIndex((s) => s.id === set.id);
          const badge = set.company ? (
            <span
              data-testid="company-set"
              title={shared ? "A company tool set: you can use its tools, not change them" : "You published this set to your company"}
              className="rounded-[2px] border border-border px-1 text-ws-xs text-muted"
            >
              Company
            </span>
          ) : null;
          if (renaming === set.id) {
            return (
              <div key={set.id} className="flex h-8 items-center border-b border-border px-2" data-testid="tool-set">
                <NameField
                  initial={set.name}
                  label="Tool set name"
                  onDone={(name) => {
                    setRenaming(null);
                    if (name !== null) void rename(set, name);
                  }}
                />
              </div>
            );
          }
          return (
            <div key={set.id} data-testid="tool-set" onDoubleClick={(e) => !shared && (e.target as HTMLElement).closest("button[aria-expanded]") && setRenaming(set.id)}>
              <Collapsible
                title={`${set.name} (${set.tools.length})`}
                open={searching || !collapsed.has(set.id)}
                onOpenChange={(open) =>
                  setCollapsed((c) => {
                    const next = new Set(c);
                    if (open) next.delete(set.id);
                    else next.add(set.id);
                    return next;
                  })
                }
                actions={
                  shared ? (
                    <>
                      {badge}
                      <IconButton size="xs" label={`Export ${set.name}`} icon={Download} onClick={() => void exportSet(set)} />
                    </>
                  ) : (
                  <>
                    {badge}
                    {canPublish ? (
                      <IconButton
                        size="xs"
                        label={set.company === "published" ? `Withdraw ${set.name} from your company` : `Publish ${set.name} to your company`}
                        icon={Building2}
                        aria-pressed={set.company === "published"}
                        onClick={() => void publish(set, set.company !== "published")}
                      />
                    ) : null}
                    <IconButton size="xs" label={`Rename ${set.name}`} icon={Pencil} onClick={() => setRenaming(set.id)} />
                    <IconButton size="xs" label={`Move ${set.name} up`} icon={ArrowUp} disabled={searching || i === 0} onClick={() => void move(set, -1)} />
                    <IconButton size="xs" label={`Move ${set.name} down`} icon={ArrowDown} disabled={searching || i === own.length - 1} onClick={() => void move(set, 1)} />
                    <IconButton size="xs" label={`Export ${set.name}`} icon={Download} onClick={() => void exportSet(set)} />
                    <IconButton size="xs" label={`Delete ${set.name}`} icon={Trash2} onClick={() => setDeleting(set)} />
                  </>
                  )
                }
              >
                {set.tools.length === 0 ? (
                  <p className="text-ws-sm text-muted">{shared ? "No tools yet." : "No tools yet. Select a markup and add it to the Tool Chest."}</p>
                ) : (
                  <ul className="grid gap-1" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${tileColumn(size)}px, 1fr))` }} aria-label={`${set.name} tools`}>
                    {set.tools.map((tool) => (
                      <ToolTile key={tool.id} tool={tool} size={size} />
                    ))}
                  </ul>
                )}
              </Collapsible>
            </div>
          );
        })}
        {createField}
      </div>
      <TileSizeBar />
      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title="Delete tool set?"
        description={deleting ? deleteSetText(deleting) : ""}
        actionLabel={deleting && deleting.tools.length > 0 ? `Delete set and ${deleting.tools.length} ${deleting.tools.length === 1 ? "tool" : "tools"}` : "Delete set"}
        destructive
        onAction={() => {
          if (deleting) void remove(deleting);
          setDeleting(null);
        }}
      />
    </div>
  );
}
