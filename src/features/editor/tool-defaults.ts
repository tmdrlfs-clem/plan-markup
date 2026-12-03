// Each markup type's default style (Bluebeam's "Set as default"): the
// Properties panel saves a selected markup's style as the one new markups of
// its type start with. Kept in this browser (per user's machine), like the
// tool settings Revu keeps in its profile. A text markup's face and format
// also go to the text format bar, which formats the next text.

import { createStore } from "zustand/vanilla";

import { markupStyleSchema, type Markup, type MarkupStyle, type MarkupType } from "@/core/schema/markup";

import { textFormatStore } from "./text-format";

const STORAGE_KEY = "pm.toolDefaults.v1";

export type ToolDefaults = Partial<Record<MarkupType, MarkupStyle>>;

function load(): ToolDefaults {
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const out: ToolDefaults = {};
    for (const [type, style] of Object.entries(parsed as Record<string, unknown>)) {
      const ok = markupStyleSchema.safeParse(style);
      if (ok.success) out[type as MarkupType] = ok.data;
    }
    return out;
  } catch {
    return {};
  }
}

function save(defaults: ToolDefaults): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(defaults));
  } catch {
    // Storage blocked or full: the default lasts this session only.
  }
}

export const toolDefaultsStore = createStore<ToolDefaults>(() => load());

/** Types whose style is fixed or chosen elsewhere: no default to set. */
const NO_DEFAULT: ReadonlySet<MarkupType> = new Set<MarkupType>(["whiteout", "eraser", "image", "zone", "link"]);

/** Whether a markup's style can be saved as its type's default. */
export function canSetDefault(m: Markup): boolean {
  return !NO_DEFAULT.has(m.type);
}

const TEXT_TYPES: ReadonlySet<MarkupType> = new Set<MarkupType>(["text", "typewriter", "callout", "cloudplus", "note"]);

/** Saves `m`'s style as its type's default (a text box's cloud border stays the Text cloud tool's). */
export function setDefaultStyle(m: Markup): void {
  if (!canSetDefault(m)) return;
  const style: MarkupStyle = { ...m.style };
  delete style.cloud;
  const next = { ...toolDefaultsStore.getState(), [m.type]: style };
  toolDefaultsStore.setState(next, true);
  save(next);
  if (TEXT_TYPES.has(m.type)) {
    textFormatStore.setState(
      {
        fontSize: style.fontSize,
        color: style.color,
        font: style.font,
        bold: style.bold,
        italic: style.italic,
        underline: style.underline,
        strike: style.strike,
        align: style.align,
      },
      true,
    );
  }
}

/** Forgets the type's default: its markups start in the app's style again. */
export function clearDefaultStyle(type: MarkupType): void {
  const next = { ...toolDefaultsStore.getState() };
  delete next[type];
  toolDefaultsStore.setState(next, true);
  save(next);
}

/** The style a new markup of `type` starts with: its saved default, else `fallback`. */
export function defaultStyleFor(type: MarkupType, fallback: MarkupStyle): MarkupStyle {
  const saved = toolDefaultsStore.getState()[type];
  return saved ? { ...saved } : fallback;
}

/** `m` in its type's saved default style (kept as it is when there is none). */
export function withDefaultStyle<M extends Markup>(m: M): M {
  const saved = toolDefaultsStore.getState()[m.type];
  if (!saved) return m;
  // A Text cloud box keeps its cloud.
  return { ...m, style: { ...saved, ...(m.style.cloud ? { cloud: true } : {}) } };
}
