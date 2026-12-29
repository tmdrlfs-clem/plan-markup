"use client";

import type { ReactNode } from "react";

import { StatusBarItem } from "@/components/ui/status-bar-item";
import type { Calibration } from "@/core/calibration/calibration";
import type { PageGeometry } from "@/core/render/view";
import { SaveIndicator } from "@/features/markup-set/save-indicator";
import { CursorReadout, PageSizeItem, ScaleIndicator, SnapToggles, ZoomItem, type ScaleState } from "@/features/viewer";

export interface WorkspaceStatusBarProps {
  fileName?: string | null;
  zoom?: number | null;
  /** The PagePager (Story 3.3); renders nothing without a drawing. */
  pager?: ReactNode;
  /** Polite announcement, e.g. "Page 3 of 12, A1721" (Story 3.3 AC 6). */
  announcement?: string;
  /** The shown page (points, /Rotate applied; its box and UserUnit for the cursor readout) (Story 3.7). */
  page?: PageGeometry | null;
  /** The shown page's scale (Story 3.7; detected 4.2, calibrated 4.3). */
  scale?: ScaleState | null;
  /** Story 4.3: the shown page's calibration (the cursor reads in real units) and the ScaleIndicator's action. */
  calibration?: Calibration | null;
  onCalibrate?: () => void;
}

/**
 * 24 px status bar in a fixed order (UX-DR7, Story 3.7 AC 1): file name (left) · page
 * pager (centred, so it does not move as other items change width) · page size ·
 * scale · snap toggles · cursor X/Y · zoom · save state (right)
 * (Story 6.3's SaveIndicator). Until a drawing is open only
 * the empty item shows. The file name truncates first; below 1440 px the page
 * size shows as an icon with its size in the tooltip, so the bar fits 1280 px
 * on one line. The right-hand items never go under the pager (founder
 * 2026-12-10): their column is at least as wide as they are, so on a narrow
 * bar the pager sits left of centre (still, as those items keep one width).
 * Page changes are announced through a visually hidden polite
 * live region (the interactive items are not inside it); the cursor and zoom
 * are never announced (AC 7).
 */
export function WorkspaceStatusBar({
  fileName = null,
  zoom = null,
  pager = null,
  announcement = "",
  page = null,
  scale = null,
  calibration = null,
  onCalibrate,
}: WorkspaceStatusBarProps) {
  const open = fileName !== null;
  return (
    <div
      className="grid h-6 min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(max-content,1fr)] items-center gap-1 overflow-hidden px-1"
      data-testid="status-bar"
    >
      <div className="flex min-w-0 items-center">
        <StatusBarItem
          label={fileName ?? "No drawing open"}
          tooltip={fileName ?? undefined}
          fileName={fileName !== null}
          data-testid="status-file"
          className="min-w-0 shrink"
        />
      </div>
      {/* The pager sits in its own centre column, so it stays put while the cursor readout changes width. */}
      <div className="flex items-center justify-center">{open ? pager : null}</div>
      {open ? (
        <div className="flex min-w-0 items-center justify-end gap-1">
          {page ? <PageSizeItem page={page} /> : null}
          {scale ? <ScaleIndicator state={scale} onCalibrate={onCalibrate} /> : null}
          <SnapToggles />
          <CursorReadout page={page} calibration={calibration} />
          {zoom !== null ? <ZoomItem zoom={zoom} /> : null}
          {/* Story 6.3: the SaveIndicator. */}
          <SaveIndicator />
        </div>
      ) : (
        <div />
      )}
      <span role="status" aria-live="polite" data-testid="status-announcement" className="sr-only">
        {announcement}
      </span>
    </div>
  );
}
