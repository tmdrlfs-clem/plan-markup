"use client";

// The text format bar (Bluebeam toolbar set, founder 2026-11-21): the face,
// size, colour, bold, italic, underline, strikethrough and alignment of text.
// With text markups selected (text box, typewriter, callout, Cloud+) a change
// applies to them, one undo step (as Properties); with none, it sets how the
// next text is made. Founder 2026-12-30: it starts with the Text box tool itself.

import { AlignCenter, AlignLeft, AlignRight, Bold, Italic, Strikethrough, Type, Underline } from "lucide-react";
import { useStore } from "zustand";

import { Select } from "@/components/ui/select";
import { ToggleButton } from "@/components/ui/toggle-button";
import { Toolbar, ToolbarSeparator, ToolbarToggleGroup, ToolbarToggleItem } from "@/components/ui/toolbar";
import { hasTextFormat, sharedValue, type PropertyChange } from "@/core/markup/properties";
import { EMBEDDED_FONT_IDS, EMBEDDED_FONTS } from "@/core/pdf/font-families";
import type { Markup, MarkupStyle } from "@/core/schema/markup";
import { hasDocument, pickTool, viewerStore } from "@/features/viewer";

import { editorStore, markupsOf } from "./editor-store";
import { changeProperties } from "./properties";
import { textFormatStore, type TextFormat } from "./text-format";

export const FONT_OPTIONS: readonly { value: "" | NonNullable<MarkupStyle["font"]>; label: string }[] = [
  { value: "", label: "Sans (Helvetica)" },
  { value: "serif", label: "Serif (Times)" },
  { value: "mono", label: "Mono (Courier)" },
  // Founder 2026-12-05: the bundled free faces (saved into the PDF as they show).
  ...EMBEDDED_FONT_IDS.map((value) => ({ value, label: EMBEDDED_FONTS[value].label })),
];
const SIZES = [6, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 72];
const MIXED = "mixed";
/** The list's value for the default face (a list entry cannot be ""). */
const DEFAULT_FONT_VALUE = "sans";

/** Applies `change` to the selected text, or to the next text's format when none is selected. */
function useApply(documentId: string | null, targets: readonly Markup[]) {
  return (change: PropertyChange) => {
    if (documentId && targets.length > 0) {
      changeProperties(documentId, targets, change);
      return;
    }
    const next: Partial<TextFormat> = {};
    if (change.font !== undefined) next.font = change.font ?? undefined;
    if (change.align !== undefined) next.align = change.align ?? undefined;
    for (const k of ["bold", "italic", "underline", "strike"] as const) if (change[k] !== undefined) next[k] = change[k] || undefined;
    if (change.fontSize !== undefined) next.fontSize = change.fontSize;
    if (change.color !== undefined) next.color = change.color;
    textFormatStore.setState(next);
  };
}

const STYLE_KEYS = ["bold", "italic", "underline", "strike"] as const;

export function TextFormatBar() {
  const documentId = useStore(viewerStore, (s) => (hasDocument(s) ? s.documentId : null));
  const all = useStore(editorStore, (s) => markupsOf(s, documentId));
  const ids = useStore(editorStore, (s) => s.selection.ids);
  const defaults = useStore(textFormatStore);
  const chosen = new Set(ids);
  const targets = all.filter((m) => chosen.has(m.id) && hasTextFormat(m));
  const apply = useApply(documentId, targets);
  const disabled = !documentId;
  const writing = useStore(viewerStore, (s) => s.tool === "text");

  const value = <T,>(get: (s: TextFormat) => T): T | typeof MIXED =>
    targets.length > 0 ? sharedValue<T | typeof MIXED>(targets, (m) => get(m.style), MIXED) : get(defaults);
  const font = value((s) => s.font ?? "");
  const size = value((s) => s.fontSize);
  const color = value((s) => s.color.toLowerCase());
  const align = value((s) => s.align ?? "left");
  const on = (k: "bold" | "italic" | "underline" | "strike") => value((s) => !!s[k]) === true;
  const scope = targets.length > 0 ? `${targets.length} selected text markup${targets.length === 1 ? "" : "s"}` : "the next text";

  return (
    // The fields are their own tab stops, outside the Radix toolbar: inside it, Shift+Tab onto
    // the toolbar would send focus back to its current button (a loop keyboard users cannot leave).
    <div role="group" aria-label="Text format" className="flex h-9 items-center gap-1 border-b border-border bg-surface-2 px-2" data-testid="text-format-bar">
      <ToggleButton
        label="Write text"
        tooltip="Text box: drag a box on the drawing, then type"
        icon={Type}
        shortcut="T"
        look="fill"
        pressed={writing}
        disabled={disabled}
        disabledReason="Open a drawing first"
        onPressedChange={() => pickTool(writing ? "select" : "text")}
      />
      <div className="w-44 shrink-0">
        <Select
          label="Font"
          labelHidden
          disabled={disabled}
          placeholder="Mixed"
          value={font === MIXED ? "" : font || DEFAULT_FONT_VALUE}
          options={FONT_OPTIONS.map((o) => ({ value: o.value || DEFAULT_FONT_VALUE, label: o.label }))}
          onValueChange={(v) => apply({ font: v === DEFAULT_FONT_VALUE ? null : (v as PropertyChange["font"]) })}
        />
      </div>
      <div className="w-18 shrink-0">
        <Select
          label="Font size"
          labelHidden
          disabled={disabled}
          placeholder="–"
          value={size === MIXED ? "" : String(size)}
          options={(size !== MIXED && !SIZES.includes(size) ? [...SIZES, size].sort((a, b) => a - b) : SIZES).map((n) => ({ value: String(n), label: String(n) }))}
          onValueChange={(v) => apply({ fontSize: Number(v) })}
        />
      </div>
      <input
        type="color"
        aria-label="Text colour"
        title={`Colour of ${scope}`}
        className="h-7 w-8 cursor-pointer rounded-sm border border-border bg-surface-1 p-0.5 disabled:opacity-50"
        disabled={disabled}
        value={color === MIXED ? "#000000" : color}
        onChange={(e) => apply({ color: e.target.value })}
      />
      <Toolbar aria-label="Text style and alignment" className="h-9 border-0 px-0">
      {/* One tab stop with the alignment: the toolbar's arrows move between them. */}
      <ToolbarToggleGroup
        type="multiple"
        aria-label="Text style"
        value={STYLE_KEYS.filter((k) => on(k))}
        onValueChange={(v: string[]) => {
          const next = STYLE_KEYS.find((k) => v.includes(k) !== on(k));
          if (next) apply({ [next]: v.includes(next) });
        }}
      >
        <ToolbarToggleItem value="bold" label="Bold" icon={Bold} disabled={disabled} disabledReason="Open a drawing first" />
        <ToolbarToggleItem value="italic" label="Italic" icon={Italic} disabled={disabled} disabledReason="Open a drawing first" />
        <ToolbarToggleItem value="underline" label="Underline" icon={Underline} disabled={disabled} disabledReason="Open a drawing first" />
        <ToolbarToggleItem value="strike" label="Strikethrough" icon={Strikethrough} disabled={disabled} disabledReason="Open a drawing first" />
      </ToolbarToggleGroup>
      <ToolbarSeparator orientation="vertical" />
      <ToolbarToggleGroup
        type="single"
        aria-label="Text alignment"
        value={align === MIXED ? "" : align}
        onValueChange={(v) => v && apply({ align: v === "left" ? null : (v as "center" | "right") })}
      >
        <ToolbarToggleItem value="left" label="Align left" icon={AlignLeft} disabled={disabled} disabledReason="Open a drawing first" />
        <ToolbarToggleItem value="center" label="Align centre" icon={AlignCenter} disabled={disabled} disabledReason="Open a drawing first" />
        <ToolbarToggleItem value="right" label="Align right" icon={AlignRight} disabled={disabled} disabledReason="Open a drawing first" />
      </ToolbarToggleGroup>
      </Toolbar>
      <span className="ml-2 truncate text-ws-sm text-muted">{documentId ? `Applies to ${scope}` : ""}</span>
    </div>
  );
}
