"use client";

import { FileUp, HardDrive } from "lucide-react";
import { openNewDocument } from "./new-document-dialog";
import { useRef, useState, type DragEvent } from "react";

import { Button } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";

export interface RecentDrawing {
  id: string;
  name: string;
  /** e.g. "12 pages · 3 Nov 2026" (Story 6.6). */
  detail?: string;
  /** This browser knows where the PDF is on the computer: it opens without looking for it. */
  onComputer?: boolean;
}

export interface EmptyWorkspaceProps {
  /** Opens the file picker (shared with File › Open…, the toolbar and Ctrl+O). */
  onOpen: () => void;
  /** Dropped files. */
  onOpenFiles: (files: File[]) => void;
  /** Story 6.6: the user's newest markup sets. */
  recent: readonly RecentDrawing[];
  /** Opens a recent drawing (from the computer when known, else asks for its PDF). */
  onOpenRecent?: (id: string) => void | Promise<void>;
}

function hasFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes("Files");
}

/** Canvas area before a drawing is open: drop zone, Open and recent drawings (UX-DR30). */
export function EmptyWorkspace({ onOpen, onOpenFiles, recent, onOpenRecent }: EmptyWorkspaceProps) {
  // dragenter/dragleave fire for every child; count them so the state does not flicker.
  const depth = useRef(0);
  const [dragging, setDragging] = useState(false);

  function onDragEnter(event: DragEvent<HTMLElement>) {
    if (!hasFiles(event)) return;
    event.preventDefault();
    depth.current += 1;
    setDragging(true);
  }

  function onDragOver(event: DragEvent<HTMLElement>) {
    if (!hasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  }

  function onDragLeave() {
    depth.current = Math.max(0, depth.current - 1);
    if (depth.current === 0) setDragging(false);
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    depth.current = 0;
    setDragging(false);
    onOpenFiles(Array.from(event.dataTransfer.files));
  }

  return (
    <div
      data-testid="drop-zone"
      data-dragging={dragging || undefined}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className="flex h-full min-h-0 w-full items-center justify-center overflow-auto p-6"
    >
      <div
        className={cx(
          "flex w-full max-w-[440px] flex-col items-center gap-4 rounded-lg border-2 border-dashed px-8 py-10 text-center",
          dragging ? "border-accent bg-surface-1" : "border-border",
        )}
      >
        <FileUp size={32} aria-hidden="true" className="text-muted" />
        <h1 className="text-ws-xl font-semibold">{dragging ? "Drop to open" : "Drop a PDF here or Open…"}</h1>
        <div className="flex gap-2">
          <Button variant="primary" size="sm" onClick={onOpen}>
            Open…
          </Button>
          <Button size="sm" onClick={openNewDocument}>
            New blank…
          </Button>
        </div>
        <section aria-labelledby="recent-drawings" className="mt-2 w-full text-left">
          <h2 id="recent-drawings" className="text-ws-sm font-semibold text-muted">
            Recent drawings
          </h2>
          {recent.length === 0 ? (
            <p className="mt-1 text-ws-md text-muted">No recent drawings</p>
          ) : (
            <ul className="mt-1 flex flex-col">
              {recent.map((drawing) => (
                <li key={drawing.id}>
                  <button
                    type="button"
                    data-testid="recent-drawing"
                    onClick={() => void onOpenRecent?.(drawing.id)}
                    title={drawing.onComputer ? "Opens from where it was last opened on this computer" : "Asks for the PDF on this computer"}
                    className="flex w-full items-baseline gap-2 rounded-sm px-1 py-0.5 text-left text-ws-md hover:bg-surface-1 focus-ring"
                  >
                    {drawing.onComputer ? (
                      <HardDrive size={12} aria-hidden="true" data-testid="recent-on-computer" className="shrink-0 self-center text-muted" />
                    ) : null}
                    <span className="min-w-0 flex-1 truncate">{drawing.name}</span>
                    {drawing.onComputer ? <span className="sr-only">(on this computer)</span> : null}
                    {drawing.detail ? <span className="num shrink-0 text-ws-sm text-muted">{drawing.detail}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
