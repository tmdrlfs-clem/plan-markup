"use client";

// The Properties panel (Story 5.10, FR34, UX-DR22): the selected markups'
// subject, colour, fill, line width, opacity, text size and text, a dense form
// (label left, field right). It shows the fields every selected markup has
// (a value they do not share is left blank); a change applies at once to the
// ones not locked, as one undo step. Copy format takes the one selected
// markup's style for the format painter (properties.ts). Story 7.7: a
// revision stamp's revision, description, author and date.

import { AlignCenter, AlignLeft, AlignRight, Bold, Download, ExternalLink, Italic, PackagePlus, Strikethrough, Underline } from "lucide-react";
import { sizeText } from "@/core/markup/attachment";
import { saveAttachment } from "./attachment-tool";
import { MAX_LINK_LENGTH, NOT_A_LINK, normalizeLink } from "@/core/markup/link";
import { useId, useState, type KeyboardEvent } from "react";
import { Paintbrush } from "lucide-react";
import { useStore } from "zustand";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible } from "@/components/ui/collapsible";
import { ToggleButton } from "@/components/ui/toggle-button";
import { pageIdOf } from "@/core/calibration/calibration";
import { fromMm, layoutOf, resizable, toMm, type LayoutBox } from "@/core/markup/layout";
import { canBeTool } from "@/core/tools/tool";
import { ColorSwatchGroup } from "@/components/ui/color-swatch";
import { cx } from "@/components/ui/cx";
import { FieldShell, fieldControlClasses } from "@/components/ui/field";
import { NumberField } from "@/components/ui/number-field";
import { Select } from "@/components/ui/select";
import { toast } from "@/components/ui/toast-store";
import {
  LINE_ENDINGS,
  MAX_COMMENT_LENGTH,
  MAX_LABEL_LENGTH,
  MAX_LEGEND_TITLE,
  MAX_REVISION_AUTHOR,
  MAX_REVISION_DESCRIPTION,
  MAX_REVISION_LENGTH,
  MAX_SUBJECT_LENGTH,
  MAX_TEXT_LENGTH,
  MARKUP_STATUSES,
  MARKUP_STATUS_LABELS,
  isTextMarkup,
  legendMetaSchema,
  revisionMetaSchema,
  type LegendMarkup,
  type LegendScope,
  type LineEnding,
  type MarkupStyle,
  type Markup,
  type MarkupStatus,
  type RevisionMarkup,
  type RevisionMeta,
} from "@/core/schema/markup";
import { LINE_ENDING_LABELS, LINE_STYLES, SUBJECT_NAMES, endsOf, lineStyleOf, sharedFields, sharedValue, sizeLabel, subjectOf, type LineStyle, type PropertyChange } from "@/core/markup/properties";
import { viewerStore } from "@/features/viewer";

import { editorStore, isLocked, layersOf, markupsOf } from "./editor-store";
import { assignLayer } from "./layers";
import { addSelectionToToolChest } from "./markup-context-menu";
import { changeLayout, changeProperties, copyFormat, dropFormat, formatPainter, setLocked } from "./properties";
import { signedInAuthor } from "./revision-tool";
import { FONT_OPTIONS } from "./text-format-bar";
import { canSetDefault, setDefaultStyle } from "./tool-defaults";

/** D1: the markup colours offered (any other colour can be picked with Custom). */
export const MARKUP_COLORS: Array<{ value: string; label: string }> = [
  { value: "#ff0000", label: "Red" },
  { value: "#ff8000", label: "Orange" },
  { value: "#ffff00", label: "Yellow" },
  { value: "#00a000", label: "Green" },
  { value: "#00c0ff", label: "Cyan" },
  { value: "#0000ff", label: "Blue" },
  { value: "#ff00ff", label: "Magenta" },
  { value: "#000000", label: "Black" },
  { value: "#ffffff", label: "White" },
];

export const PAINTER_HINT = "Click a markup to apply the format. Esc cancels.";
export const LOCKED_HINT = "Locked markups keep their properties.";
export const DEFAULT_SET = "Default style set";

const MIXED = Symbol("mixed");
const NO_LAYER_VALUE = "none";
const NO_STATUS_VALUE = "none";

/** A colour field: the palette and a custom picker; `none` offers no colour (a fill). */
function ColorField({ label, value, onChange, none }: { label: string; value: string | null | typeof MIXED; onChange: (color: string | null) => void; none?: boolean }) {
  const id = useId();
  const shown = typeof value === "string" ? value.toLowerCase() : undefined;
  return (
    <FieldShell layout="workspace" label={label} htmlFor={id}>
      <div className="flex flex-wrap items-center gap-1">
        <ColorSwatchGroup aria-label={label} colors={MARKUP_COLORS} value={shown} onValueChange={(v) => onChange(v)} />
        <input
          id={id}
          type="color"
          aria-label={`Custom ${label.toLowerCase()}`}
          defaultValue={shown ?? "#000000"}
          key={shown ?? "mixed"}
          // The native change (the picker closed), not each move: one undo step.
          ref={(input) => {
            if (!input) return;
            input.onchange = () => onChange(input.value.toLowerCase());
          }}
          className="size-5 cursor-pointer rounded-sm border border-strong bg-surface-2 p-0 focus-ring"
        />
        {none ? (
          <Button size="sm" variant="ghost" aria-pressed={value === null} onClick={() => onChange(null)}>
            None
          </Button>
        ) : null}
      </div>
    </FieldShell>
  );
}

/** Story 7.7: a revision stamp's fields; a value that would not make a valid stamp is refused with why. */
function RevisionFields({ markup, onChange }: { markup: RevisionMarkup; onChange: (change: PropertyChange) => void }) {
  const r = markup.revision;
  const commit = (field: keyof RevisionMeta) => (value: string) => {
    const parsed = revisionMetaSchema.safeParse({ ...r, [field]: value });
    if (!parsed.success) {
      toast({ title: "Not changed", description: parsed.error.issues[0]?.message, variant: "warning" });
      return;
    }
    onChange({ revision: { [field]: parsed.data[field] } });
  };
  return (
    <>
      <TextValueField key={`rev:${markup.id}`} label="Revision" value={r.rev} maxLength={MAX_REVISION_LENGTH} onCommit={commit("rev")} />
      <TextValueField key={`desc:${markup.id}`} label="Description" value={r.description} maxLength={MAX_REVISION_DESCRIPTION} onCommit={commit("description")} />
      <TextValueField key={`author:${markup.id}`} label="Author" value={r.author} maxLength={MAX_REVISION_AUTHOR} onCommit={commit("author")} />
      <TextValueField key={`date:${markup.id}`} label="Date" value={r.date} placeholder="YYYY-MM-DD" maxLength={10} onCommit={commit("date")} />
    </>
  );
}

/** Story 7.8: a legend's title and scope; an empty or too long title is refused with why. */
function LegendFields({ markup, onChange }: { markup: LegendMarkup; onChange: (change: PropertyChange) => void }) {
  const l = markup.legend;
  const commitTitle = (title: string) => {
    const parsed = legendMetaSchema.shape.title.safeParse(title);
    if (!parsed.success) {
      toast({ title: "Not changed", description: parsed.error.issues[0]?.message, variant: "warning" });
      return;
    }
    onChange({ legend: { title: parsed.data } });
  };
  return (
    <>
      <TextValueField key={`legend:${markup.id}`} label="Title" value={l.title} maxLength={MAX_LEGEND_TITLE} onCommit={commitTitle} />
      <Select
        label="Counts"
        value={l.scope}
        options={[
          { value: "page", label: "This page" },
          { value: "document", label: "Whole document" },
        ]}
        onValueChange={(v) => onChange({ legend: { scope: v as LegendScope } })}
      />
    </>
  );
}

/** A text field committed on Enter or leaving it; Esc reverts. */
function TextValueField({ label, value, placeholder, maxLength, multiline, onCommit }: { label: string; value: string; placeholder?: string; maxLength: number; multiline?: boolean; onCommit: (text: string) => void }) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft !== value) onCommit(draft);
    setDraft(null);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.key === "Escape" && draft !== null) {
      e.preventDefault();
      e.stopPropagation();
      setDraft(null);
    } else if (e.key === "Enter" && (!multiline || e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      commit();
    }
  };
  const props = {
    id,
    value: draft ?? value,
    placeholder,
    maxLength,
    onChange: (e: { currentTarget: { value: string } }) => setDraft(e.currentTarget.value),
    onBlur: commit,
    onKeyDown,
  };
  return (
    <FieldShell layout="workspace" label={label} htmlFor={id}>
      {multiline ? (
        <textarea {...props} rows={3} className={cx(fieldControlClasses("workspace", false), "h-auto py-1")} />
      ) : (
        <input {...props} type="text" className={fieldControlClasses("workspace", false)} />
      )}
    </FieldShell>
  );
}

/** A one-line value shown, not edited (Type, Author, Created). */
function ReadOnlyField({ label, value }: { label: string; value: string }) {
  const id = useId();
  return (
    <FieldShell layout="workspace" label={label} htmlFor={id}>
      <output id={id} className="truncate text-ws-md text-text" title={value}>
        {value}
      </output>
    </FieldShell>
  );
}

/** "9 Dec 2026, 14:05" in the user's locale. */
function when(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString([], { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** Millimetres shown to 0.01. */
const mm2 = (v: number) => Math.round(v * 100) / 100;

const TEXT_STYLE_TOGGLES = [
  { key: "bold", label: "Bold", icon: Bold },
  { key: "italic", label: "Italic", icon: Italic },
  { key: "underline", label: "Underline", icon: Underline },
  { key: "strike", label: "Strikethrough", icon: Strikethrough },
] as const;
const ALIGNS = [
  { value: "left", label: "Align left", icon: AlignLeft },
  { value: "center", label: "Centre", icon: AlignCenter },
  { value: "right", label: "Align right", icon: AlignRight },
] as const;

export function PropertiesPanel({ emptyText }: { emptyText: string }) {
  const documentId = useStore(viewerStore, (s) => s.documentId);
  const pages = useStore(viewerStore, (s) => s.pages);
  const all = useStore(editorStore, (s) => markupsOf(s, documentId));
  const ids = useStore(editorStore, (s) => s.selection.ids);
  const painting = useStore(formatPainter, (s) => s.format !== null);
  const layers = useStore(editorStore, (s) => layersOf(s, documentId));

  const chosen = new Set(ids);
  const selected = all.filter((m) => chosen.has(m.id));
  if (!documentId || selected.length === 0) {
    return (
      <div className="flex flex-col gap-1 p-3 text-ws-md" data-testid="properties-empty">
        <p>{emptyText}</p>
        {painting ? <p className="text-ws-sm text-muted">{PAINTER_HINT}</p> : null}
      </div>
    );
  }

  const fields = new Set(sharedFields(selected));
  const change = (c: PropertyChange) => void changeProperties(documentId, selected, c);
  const locked = selected.some((m) => isLocked(m));
  const value = <T,>(get: (m: Markup) => T) => sharedValue<T | typeof MIXED>(selected, get, MIXED);
  const number = (v: number | typeof MIXED) => (v === MIXED ? null : v);
  const select = <T extends string>(v: T | typeof MIXED) => (v === MIXED ? undefined : v);
  const subject = value(subjectOf);
  const label = value((m) => m.label ?? "");
  const comment = value((m) => m.comment ?? "");
  const opacity = value((m) => Math.round((m.style.opacity ?? 1) * 100));
  const one = selected.length === 1 ? selected[0] : null;
  // Story 5.10 (D2): the format of one markup (a group's members may differ: its first).
  const source = one ?? (selected.every((m) => m.groupId && m.groupId === selected[0].groupId) ? selected[0] : null);
  // Layout: the selection's box on its page, when the markups share one page.
  const pageIndex = (() => {
    const pageId = selected[0].pageId;
    if (!selected.every((m) => m.pageId === pageId)) return -1;
    return pages.findIndex((_, i) => pageIdOf(documentId, i) === pageId);
  })();
  const page = pageIndex >= 0 ? pages[pageIndex] : undefined;
  const box = page ? layoutOf(selected, page) : null;
  const sides = box ? resizable(selected, box) : { width: false, height: false };
  const moveTo = (next: Partial<LayoutBox>) => {
    if (!page || !box) return;
    const to = { ...box, ...Object.fromEntries(Object.entries(next).map(([k, v]) => [k, fromMm(v as number, page)])) };
    changeLayout(documentId, selected, page, box, to);
  };
  const lockState = selected.every((m) => isLocked(m)) ? true : locked ? "indeterminate" : false;
  const types = new Set(selected.map((m) => m.type));
  const ends = (i: 0 | 1) => select(value((m) => endsOf(m)[i]));
  const endOptions = LINE_ENDINGS.map((e) => ({ value: e, label: LINE_ENDING_LABELS[e] }));
  const canTool = selected.some((m) => canBeTool(m));

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="properties-panel">
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <p className="text-ws-sm text-muted">{one ? subjectOf(one) : `${selected.length} markups`}</p>
        <Button
          size="sm"
          variant="ghost"
          aria-pressed={painting}
          disabled={!source && !painting}
          title="Copy this markup's format, then click a markup to apply it"
          onClick={() => (painting ? dropFormat() : source && copyFormat(source))}
        >
          <Paintbrush size={14} aria-hidden="true" />
          Copy format
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {painting || locked ? (
          <div className="flex flex-col gap-1 px-3 pt-2">
            {painting ? <p className="text-ws-sm text-muted">{PAINTER_HINT}</p> : null}
            {locked ? <p className="text-ws-sm text-muted">{LOCKED_HINT}</p> : null}
          </div>
        ) : null}

        {/* Founder 2026-12-09: Revu's Properties sections. */}
        <Collapsible title="General" defaultOpen>
          <div className="flex flex-col gap-2">
            <ReadOnlyField label="Type" value={types.size === 1 ? SUBJECT_NAMES[selected[0].type] : "Mixed"} />
            {fields.has("subject") ? (
              <TextValueField
                key={`subject:${ids.join()}`}
                label="Subject"
                value={subject === MIXED ? "" : subject}
                placeholder={subject === MIXED ? "Mixed" : undefined}
                maxLength={MAX_SUBJECT_LENGTH}
                onCommit={(s) => change({ subject: s })}
              />
            ) : null}
            {fields.has("label") ? (
              <TextValueField
                key={`label:${ids.join()}`}
                label="Label"
                value={label === MIXED ? "" : label}
                placeholder={label === MIXED ? "Mixed" : undefined}
                maxLength={MAX_LABEL_LENGTH}
                onCommit={(s) => change({ label: s })}
              />
            ) : null}
            {/* A revision stamp has its own Author (what it prints). */}
            {one?.type === "revision" ? null : <ReadOnlyField label="Author" value={signedInAuthor()} />}
            {one ? <ReadOnlyField label="Created" value={when(one.createdAt)} /> : null}
            {fields.has("status") ? (
              <Select
                label="Status"
                value={select(value((m) => m.status ?? NO_STATUS_VALUE))}
                placeholder="Mixed"
                options={[{ value: NO_STATUS_VALUE, label: "None" }, ...MARKUP_STATUSES.map((st) => ({ value: st, label: MARKUP_STATUS_LABELS[st] }))]}
                onValueChange={(v) => change({ status: v === NO_STATUS_VALUE ? null : (v as MarkupStatus) })}
              />
            ) : null}
            {/* Story 5.12: the layer, once the document has layers. */}
            {layers.length > 0 ? (
              <Select
                label="Layer"
                value={select(value((m) => m.layerId ?? NO_LAYER_VALUE))}
                placeholder="Mixed"
                options={[{ value: NO_LAYER_VALUE, label: "No layer" }, ...layers.map((l) => ({ value: l.id, label: l.name }))]}
                onValueChange={(v) => void assignLayer(documentId, selected, v === NO_LAYER_VALUE ? null : v)}
              />
            ) : null}
            <Checkbox label="Lock" checked={lockState} onCheckedChange={(c) => setLocked(documentId, selected, c === true)} />
            {fields.has("comment") ? (
              <TextValueField
                key={`comment:${ids.join()}`}
                label="Comments"
                multiline
                value={comment === MIXED ? "" : comment}
                placeholder={comment === MIXED ? "Mixed" : undefined}
                maxLength={MAX_COMMENT_LENGTH}
                onCommit={(s) => change({ comment: s })}
              />
            ) : null}
          </div>
        </Collapsible>

        {(fields.has("text") && one) || fields.has("revision") || fields.has("legend") || fields.has("link") || fields.has("attachment") ? (
          <Collapsible title={one ? SUBJECT_NAMES[one.type] : "Content"} defaultOpen>
            <div className="flex flex-col gap-2">
              {fields.has("revision") && one?.type === "revision" ? <RevisionFields markup={one} onChange={change} /> : null}
              {fields.has("legend") && one?.type === "legend" ? <LegendFields markup={one} onChange={change} /> : null}
              {fields.has("attachment") && one?.type === "attachment" ? (
                <>
                  <p className="text-ws-md text-text break-all" data-testid="attachment-name">
                    {one.name} <span className="text-muted num">({sizeText(Math.floor((one.data.length * 3) / 4))})</span>
                  </p>
                  <Button size="sm" variant="secondary" onClick={() => saveAttachment(one)}>
                    <Download size={14} aria-hidden="true" />
                    Save file
                  </Button>
                </>
              ) : null}
              {fields.has("link") && one?.type === "link" ? (
                <>
                  <TextValueField
                    key={`link:${one.id}`}
                    label="Link"
                    value={one.uri}
                    maxLength={MAX_LINK_LENGTH}
                    onCommit={(t) => {
                      const uri = normalizeLink(t);
                      if (uri) change({ uri });
                      else toast({ title: NOT_A_LINK, variant: "warning" });
                    }}
                  />
                  <Button size="sm" variant="secondary" onClick={() => window.open(one.uri, "_blank", "noopener,noreferrer")}>
                    <ExternalLink size={14} aria-hidden="true" />
                    Open link
                  </Button>
                </>
              ) : null}
              {fields.has("text") && one && isTextMarkup(one) ? (
                <TextValueField key={`text:${one.id}`} label="Text" multiline value={one.text} maxLength={MAX_TEXT_LENGTH} onCommit={(t) => change({ text: t })} />
              ) : null}
              {/* Insert text's text; Replace text's replacement. */}
              {fields.has("text") && one?.type === "caret" ? (
                <TextValueField key={`text:${one.id}`} label="Text to insert" multiline value={one.text} maxLength={MAX_TEXT_LENGTH} onCommit={(t) => t.trim() && change({ text: t })} />
              ) : null}
              {fields.has("text") && one?.type === "strikethrough" && one.replacement !== undefined ? (
                <TextValueField key={`text:${one.id}`} label="Replace with" multiline value={one.replacement} maxLength={MAX_TEXT_LENGTH} onCommit={(t) => t.trim() && change({ text: t })} />
              ) : null}
            </div>
          </Collapsible>
        ) : null}

        <Collapsible title="Appearance" defaultOpen>
          <div className="flex flex-col gap-2">
            {fields.has("color") ? <ColorField label="Colour" value={value((m) => m.style.color.toLowerCase())} onChange={(c) => c && change({ color: c })} /> : null}
            {fields.has("fill") ? <ColorField label="Fill" none value={value((m) => m.style.fill?.toLowerCase() ?? null)} onChange={(c) => change({ fill: c })} /> : null}
            {fields.has("width") ? (
              <NumberField label="Line width" suffix="pt" min={0.25} max={144} step={0.5} value={number(value((m) => m.style.width))} onValueChange={(w) => w > 0 && change({ width: w })} />
            ) : null}
            {fields.has("lineStyle") ? (
              <Select
                label="Line style"
                value={select(value((m) => lineStyleOf(m.style.dash, m.style.width)))}
                placeholder="Mixed"
                options={[...LINE_STYLES, ...(selected.some((m) => lineStyleOf(m.style.dash, m.style.width) === "custom") ? [{ value: "custom", label: "Custom (imported)" }] : [])]}
                onValueChange={(v) => v !== "custom" && change({ lineStyle: v as LineStyle })}
              />
            ) : null}
            {fields.has("ends") ? (
              <>
                <Select label="Start" value={ends(0)} placeholder="Mixed" options={endOptions} onValueChange={(v) => change({ lineStart: v as LineEnding })} />
                <Select label="End" value={ends(1)} placeholder="Mixed" options={endOptions} onValueChange={(v) => change({ lineEnd: v as LineEnding })} />
              </>
            ) : null}
            {fields.has("border") ? (
              <Select
                label="Border"
                value={select(value((m) => (m.style.cloud ? "cloud" : "plain")))}
                placeholder="Mixed"
                options={[
                  { value: "plain", label: "Plain" },
                  { value: "cloud", label: "Cloud" },
                ]}
                onValueChange={(v) => change({ cloud: v === "cloud" })}
              />
            ) : null}
            {fields.has("opacity") ? (
              <NumberField label="Opacity" suffix="%" min={0} max={100} step={5} value={number(opacity)} onValueChange={(o) => change({ opacity: o / 100 })} />
            ) : null}
            {fields.has("highlight") ? (
              <Checkbox
                label="Highlight"
                title="Show what is under the markup through it, as a highlighter does"
                checked={tri(value((m) => !!m.style.highlight))}
                onCheckedChange={(c) => change({ highlight: c === true })}
              />
            ) : null}
            {fields.has("caption") ? (
              <Checkbox label="Show caption" checked={tri(value((m) => !m.style.hideCaption))} onCheckedChange={(c) => change({ hideCaption: c !== true })} />
            ) : null}
            {fields.has("textFormat") ? (
              <Select
                label="Font"
                value={select(value((m) => m.style.font ?? DEFAULT_FONT_VALUE))}
                placeholder="Mixed"
                options={FONT_OPTIONS.map((f) => ({ value: f.value || DEFAULT_FONT_VALUE, label: f.label }))}
                onValueChange={(v) => change({ font: v === DEFAULT_FONT_VALUE ? null : (v as MarkupStyle["font"]) })}
              />
            ) : null}
            {fields.has("fontSize") ? (
              <NumberField label={sizeLabel(selected)} suffix="pt" min={1} max={144} step={1} value={number(value((m) => m.style.fontSize))} onValueChange={(f) => f > 0 && change({ fontSize: f })} />
            ) : null}
            {fields.has("textColor") ? (
              <ColorField label="Text colour" value={value((m) => (m.style.textColor ?? m.style.color).toLowerCase())} onChange={(c) => c && change({ textColor: c })} />
            ) : null}
            {fields.has("textFormat") ? (
              <FieldShell layout="workspace" label="Font style" htmlFor="properties-font-style">
                <div id="properties-font-style" role="group" aria-label="Font style" className="flex flex-wrap items-center gap-1">
                  {TEXT_STYLE_TOGGLES.map((t) => (
                    <ToggleButton
                      key={t.key}
                      label={t.label}
                      icon={t.icon}
                      pressed={value((m) => !!m.style[t.key]) === true}
                      onPressedChange={(on) => change({ [t.key]: on })}
                    />
                  ))}
                  <span aria-hidden="true" className="mx-1 h-5 w-px bg-border" />
                  {ALIGNS.map((a) => (
                    <ToggleButton
                      key={a.value}
                      label={a.label}
                      icon={a.icon}
                      pressed={value((m) => m.style.align ?? "left") === a.value}
                      onPressedChange={() => change({ align: a.value === "left" ? null : a.value })}
                    />
                  ))}
                </div>
              </FieldShell>
            ) : null}
          </div>
        </Collapsible>

        {box && page ? (
          <Collapsible title="Layout">
            <div className="flex flex-col gap-2" data-testid="properties-layout">
              <NumberField label="X" suffix="mm" step={1} value={mm2(toMm(box.x, page))} onValueChange={(v) => moveTo({ x: v })} />
              <NumberField label="Y" suffix="mm" step={1} value={mm2(toMm(box.y, page))} onValueChange={(v) => moveTo({ y: v })} />
              <NumberField label="Width" suffix="mm" min={0.1} step={1} disabled={!sides.width} value={mm2(toMm(box.width, page))} onValueChange={(v) => v > 0 && moveTo({ width: v })} />
              <NumberField label="Height" suffix="mm" min={0.1} step={1} disabled={!sides.height} value={mm2(toMm(box.height, page))} onValueChange={(v) => v > 0 && moveTo({ height: v })} />
              <p className="text-ws-sm text-muted">From the sheet&apos;s top left, on paper.</p>
            </div>
          </Collapsible>
        ) : null}

        <Collapsible title="Options">
          <div className="flex flex-wrap gap-2">
            {one && canSetDefault(one) ? (
              <Button
                size="sm"
                variant="secondary"
                title={`New ${SUBJECT_NAMES[one.type]} markups start in this style`}
                onClick={() => {
                  setDefaultStyle(one);
                  toast({ title: DEFAULT_SET, description: `New ${SUBJECT_NAMES[one.type]} markups start in this style.` });
                }}
              >
                Set as default
              </Button>
            ) : null}
            <Button size="sm" variant="secondary" disabled={!canTool || pageIndex < 0} onClick={() => void addSelectionToToolChest(documentId, pageIndex, page?.userUnit ?? 1)}>
              <PackagePlus size={14} aria-hidden="true" />
              Add to Tool Chest…
            </Button>
          </div>
        </Collapsible>
      </div>
    </div>
  );
}

/** A checkbox's state from a shared value. */
function tri(v: boolean | typeof MIXED): boolean | "indeterminate" {
  return v === MIXED ? "indeterminate" : v;
}

const DEFAULT_FONT_VALUE = "sans";
