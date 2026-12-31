"use client";

// Page editing (Story 12.1 / 12.3, founder 2026-12-05): Document → Insert,
// Delete, Extract, Split and Combine, and the same in the thumbnails'
// right-click menu. Each asks in a small dialog that starts from the pages
// picked in Thumbnails (Ctrl / Shift + click), else the current page.

import { ArrowDown, ArrowUp, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createStore } from "zustand/vanilla";
import { useStore } from "zustand";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ContextMenuItem, ContextMenuSeparator } from "@/components/ui/context-menu";
import { Dialog, DialogFooter, DialogPrimary } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { NumberField } from "@/components/ui/number-field";
import { Select } from "@/components/ui/select";
import { TextField } from "@/components/ui/text-field";
import { toast } from "@/components/ui/toast-store";
import { parsePageRange } from "@/core/export/page-range";
import { formatPageRanges, splitEvery } from "@/core/pdf/page-edit";
import { registerFallbackUndo } from "@/features/editor";
import { clearPickedPages, pageMenuStore, selectedPages, tabsStore, viewerStore, viewerTabs } from "@/features/viewer";

import { announce, combineDrawings, deletePages, extractPages, insertPages, pageEditAt, pageEditLabel, splitDrawing, undoPageEdit, type CombineItem, type PageEditResult } from "./page-edit";
import { exportBlocked } from "./run-export";

export type PageEditKind = "insert" | "delete" | "extract" | "split" | "combine";

const TITLES: Record<PageEditKind, string> = { insert: "Insert pages", delete: "Delete pages", extract: "Extract pages", split: "Split drawing", combine: "Combine drawings" };

/** The open dialog (null: none), the pages it starts from, and an edit in progress. */
export const pageEditStore = createStore<{ kind: PageEditKind | null; pages: number[]; busy: boolean }>(() => ({ kind: null, pages: [], busy: false }));

/** Opens a page command's dialog for `pages` (the picked pages by default), or says why not. */
export function openPageEdit(kind: PageEditKind, pages: readonly number[] = selectedPages()): void {
  if (kind !== "combine") {
    const blocked = exportBlocked();
    if (blocked) return void toast({ title: `Cannot ${TITLES[kind].toLowerCase()}`, description: blocked, variant: "warning" });
  }
  pageEditStore.setState({ kind, pages: [...pages], busy: false });
}

const close = () => pageEditStore.setState({ kind: null, busy: false });

/** Runs an edit (one at a time), closes the dialog when it worked, and says what happened. */
async function run(kind: PageEditKind, edit: () => Promise<PageEditResult>): Promise<void> {
  if (pageEditStore.getState().busy) return;
  pageEditStore.setState({ busy: true });
  const tabId = tabsStore.getState().activeId ?? undefined;
  let out: PageEditResult;
  try {
    out = await edit();
  } catch {
    out = { ok: false, reason: "The pages could not be changed." };
  }
  pageEditStore.setState({ busy: false });
  if (out.ok) {
    close();
    clearPickedPages();
  }
  // Delete and Insert change the drawing in its tab: Undo puts it back.
  announce(out, TITLES[kind], out.ok && (kind === "delete" || kind === "insert") ? tabId : undefined);
}

/** Mounted once in the workspace: the dialogs, the thumbnails' menu and Ctrl+Z after a page edit. */
export function PageEditDialog() {
  const kind = useStore(pageEditStore, (s) => s.kind);

  useEffect(() => {
    pageMenuStore.setState({
      render: (pages) => (
        <>
          <ContextMenuItem onSelect={() => openPageEdit("insert", pages)}>Insert pages…</ContextMenuItem>
          <ContextMenuItem onSelect={() => openPageEdit("delete", pages)}>{pages.length > 1 ? `Delete ${pages.length} pages…` : "Delete page…"}</ContextMenuItem>
          <ContextMenuItem onSelect={() => openPageEdit("extract", pages)}>{pages.length > 1 ? `Extract ${pages.length} pages…` : "Extract page…"}</ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => openPageEdit("split", pages)}>Split drawing…</ContextMenuItem>
          <ContextMenuItem onSelect={() => openPageEdit("combine", pages)}>Combine drawings…</ContextMenuItem>
        </>
      ),
    });
    const off = registerFallbackUndo({
      label: (tabId) => pageEditLabel(tabId),
      at: pageEditAt,
      run: (tabId) => {
        if (!pageEditLabel(tabId)) return false;
        void undoPageEdit(tabId);
        return true;
      },
    });
    return () => {
      off();
      pageMenuStore.setState({ render: null });
    };
  }, []);

  if (!kind) return null;
  return <PageEditForm kind={kind} />;
}

function PageEditForm({ kind }: { kind: PageEditKind }) {
  const busy = useStore(pageEditStore, (s) => s.busy);
  const start = useStore(pageEditStore, (s) => s.pages);
  const pageCount = useStore(viewerStore, (s) => s.pageCount);
  const fileName = useStore(viewerStore, (s) => s.fileName);
  const form = kind === "insert" ? <InsertForm start={start} pageCount={pageCount} /> : kind === "combine" ? <CombineForm /> : kind === "split" ? <SplitForm pageCount={pageCount} /> : <PagesForm kind={kind} start={start} pageCount={pageCount} />;
  return (
    <Dialog
      open
      onOpenChange={(o) => (o || busy ? undefined : close())}
      title={TITLES[kind]}
      description={kind === "combine" ? "Choose drawings and their order. The combined drawing opens in a new tab, with each open drawing's markups on its pages." : `${fileName ?? "This drawing"}, ${pageCount} ${pageCount === 1 ? "page" : "pages"}.`}
      size="sm"
      footer={null}
    >
      {form}
    </Dialog>
  );
}

/** The dialog's buttons. */
function Footer({ label, disabled, onRun }: { label: string; disabled: boolean; onRun: () => void }) {
  const busy = useStore(pageEditStore, (s) => s.busy);
  return (
    <div className="mt-4">
      <DialogFooter
        secondary={
          <Button variant="ghost" disabled={busy} onClick={close}>
            Cancel
          </Button>
        }
        primary={
          <DialogPrimary disabled={busy || disabled} onClick={onRun}>
            {busy ? "Working…" : label}
          </DialogPrimary>
        }
      />
    </div>
  );
}

/** Delete and Extract: which pages (and for Extract, whether they leave the drawing). */
function PagesForm({ kind, start, pageCount }: { kind: "delete" | "extract"; start: readonly number[]; pageCount: number }) {
  const [range, setRange] = useState(() => formatPageRanges(start));
  const [remove, setRemove] = useState(false);
  const parsed = parsePageRange(range, pageCount);
  const n = parsed.ok ? parsed.pages.length : 0;
  const error = range.trim() !== "" && !parsed.ok ? parsed.reason : kind === "delete" && n === pageCount ? "A drawing needs at least one page." : undefined;
  const label = kind === "delete" ? `Delete ${n} ${n === 1 ? "page" : "pages"}` : `Extract ${n} ${n === 1 ? "page" : "pages"}`;
  return (
    <div className="flex flex-col gap-3">
      <TextField label="Pages" placeholder="1-3, 5" value={range} onChange={(e) => setRange(e.target.value)} error={error} autoFocus />
      {kind === "delete" ? (
        <p className="text-ws-sm text-muted">Their markups are deleted with them. Ctrl+Z puts the pages back. The PDF on your computer changes when you Save.</p>
      ) : (
        <>
          <Checkbox label="Delete them from this drawing" checked={remove} onCheckedChange={(v) => setRemove(v === true)} />
          <p className="text-ws-sm text-muted">The pages open in a new tab with their markups. Save as… keeps them as a PDF.</p>
        </>
      )}
      <Footer
        label={label}
        disabled={!parsed.ok || !!error}
        onRun={() => parsed.ok && void run(kind, () => (kind === "delete" ? deletePages(parsed.pages) : extractPages(parsed.pages, remove)))}
      />
    </div>
  );
}

/** Insert: pages of a PDF or blank pages, before or after a page. */
function InsertForm({ start, pageCount }: { start: readonly number[]; pageCount: number }) {
  const [what, setWhat] = useState<"file" | "blank">("file");
  const [file, setFile] = useState<File | null>(null);
  const [blanks, setBlanks] = useState(1);
  const [side, setSide] = useState<"after" | "before">("after");
  const [page, setPage] = useState((start.at(-1) ?? 0) + 1);
  const input = useRef<HTMLInputElement>(null);
  const valid = page >= 1 && page <= pageCount && (what === "blank" ? blanks >= 1 && blanks <= 100 : file !== null);
  const at = side === "after" ? page : page - 1;
  return (
    <div className="flex flex-col gap-3">
      <Select
        label="Insert"
        value={what}
        onValueChange={(v) => setWhat(v as "file" | "blank")}
        options={[
          { value: "file", label: "Pages from a PDF" },
          { value: "blank", label: "Blank pages" },
        ]}
      />
      {what === "file" ? (
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => input.current?.click()}>
            Choose PDF…
          </Button>
          <span className="min-w-0 truncate text-ws-sm text-muted" data-testid="insert-file">
            {file ? file.name : "No file chosen"}
          </span>
          <input
            ref={input}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            aria-label="PDF to insert"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </div>
      ) : (
        <NumberField label="How many" min={1} max={100} step={1} value={blanks} onValueChange={(n) => setBlanks(Math.round(n))} />
      )}
      <div className="flex gap-2">
        <div className="flex-1">
          <Select
            label="Where"
            value={side}
            onValueChange={(v) => setSide(v as "after" | "before")}
            options={[
              { value: "after", label: "After page" },
              { value: "before", label: "Before page" },
            ]}
          />
        </div>
        <div className="w-24">
          <NumberField label="Page" min={1} max={pageCount} step={1} value={page} onValueChange={(n) => setPage(Math.round(n))} />
        </div>
      </div>
      {what === "blank" ? <p className="text-ws-sm text-muted">Blank pages are the size of the page beside them.</p> : null}
      <Footer label="Insert" disabled={!valid} onRun={() => void run("insert", () => insertPages(what === "blank" ? { blank: blanks } : { file: file! }, at))} />
    </div>
  );
}

/** Split: every N pages, or at ranges ("1-3; 4-8"). */
function SplitForm({ pageCount }: { pageCount: number }) {
  const [mode, setMode] = useState<"every" | "ranges">("every");
  const [size, setSize] = useState(1);
  const [ranges, setRanges] = useState("");
  const parts =
    mode === "every"
      ? splitEvery(pageCount, size)
      : ranges
          .split(";")
          .map((r) => r.trim())
          .filter(Boolean)
          .map((r) => parsePageRange(r, pageCount));
  const bad = parts.some((p) => !Array.isArray(p) && !p.ok);
  const pages = parts.map((p) => (Array.isArray(p) ? p : p.ok ? p.pages : []));
  const error = mode === "ranges" && ranges.trim() !== "" && bad ? `Enter parts like 1-3; 4-8 (1 to ${pageCount}).` : undefined;
  return (
    <div className="flex flex-col gap-3">
      <Select
        label="Split"
        value={mode}
        onValueChange={(v) => setMode(v as "every" | "ranges")}
        options={[
          { value: "every", label: "Every N pages" },
          { value: "ranges", label: "Into page ranges" },
        ]}
      />
      {mode === "every" ? (
        <NumberField label="Pages per part" min={1} max={Math.max(1, pageCount)} step={1} value={size} onValueChange={(n) => setSize(Math.max(1, Math.round(n)))} />
      ) : (
        <TextField label="Parts" placeholder="1-3; 4-8" value={ranges} onChange={(e) => setRanges(e.target.value)} error={error} hint="One range per part, separated by ;" />
      )}
      <p className="text-ws-sm text-muted" data-testid="split-summary">
        {bad || pages.length === 0 ? "No parts yet." : `${pages.length} ${pages.length === 1 ? "part" : "parts"}, each opened in a new tab with its markups. This drawing stays as it is.`}
      </p>
      <Footer label="Split" disabled={bad || pages.length < 2} onRun={() => void run("split", () => splitDrawing(pages))} />
    </div>
  );
}

/** Combine: open drawings and PDFs from the computer, in order. */
function CombineForm() {
  const [items, setItems] = useState<({ key: string; label: string } & CombineItem)[]>(() => {
    const active = tabsStore.getState().activeId;
    const open = viewerTabs.readyDrawings().sort((a, b) => (a.tabId === active ? -1 : b.tabId === active ? 1 : 0));
    return open.map((t) => ({ key: t.tabId, label: t.file.name, tabId: t.tabId }));
  });
  const input = useRef<HTMLInputElement>(null);
  const move = (i: number, d: -1 | 1) =>
    setItems((list) => {
      const next = [...list];
      const j = i + d;
      if (j < 0 || j >= next.length) return list;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  return (
    <div className="flex flex-col gap-3">
      <ol className="flex flex-col gap-1" aria-label="Drawings to combine" data-testid="combine-list">
        {items.map((item, i) => (
          <li key={item.key} className="flex items-center gap-1 rounded-sm border border-border px-2 py-1 text-ws-sm">
            <span className="num w-5 text-muted">{i + 1}</span>
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {"file" in item ? <span className="text-ws-xs text-muted">from computer</span> : null}
            <IconButton icon={ArrowUp} label={`Move ${item.label} up`} size="sm" disabled={i === 0} onClick={() => move(i, -1)} />
            <IconButton icon={ArrowDown} label={`Move ${item.label} down`} size="sm" disabled={i === items.length - 1} onClick={() => move(i, 1)} />
            <IconButton icon={X} label={`Leave out ${item.label}`} size="sm" onClick={() => setItems((list) => list.filter((x) => x.key !== item.key))} />
          </li>
        ))}
      </ol>
      <div>
        <Button variant="secondary" onClick={() => input.current?.click()}>
          Add PDFs from computer…
        </Button>
        <input
          ref={input}
          type="file"
          multiple
          accept="application/pdf,.pdf"
          className="hidden"
          aria-label="PDFs to combine"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            setItems((list) => [...list, ...files.map((file, k) => ({ key: `file-${Date.now()}-${k}`, label: file.name, file }))]);
          }}
        />
      </div>
      <Footer label={`Combine ${items.length}`} disabled={items.length < 2} onRun={() => void run("combine", () => combineDrawings(items))} />
    </div>
  );
}
