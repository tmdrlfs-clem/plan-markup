// Customizable tools (founder 2026-11-24): which buttons the Document toolbar
// and the Drawing tools rail show, in what order, and on which of the two.
//
// A layout lists item ids per surface; `hidden` holds the ids of hidden items
// and of hidden tools inside a shared slot (a flyout). Hidden items keep their
// place, so showing one again puts it back where it was. Separators are items
// too ("sep:<id>"), moved and removed like the others.
//
// Pure: no React, no storage. The server validates a stored layout with the
// same `normalizeLayout`.

export type Surface = "toolbar" | "rail";
export const SURFACES: readonly Surface[] = ["toolbar", "rail"];

export interface ToolLayout {
  toolbar: string[];
  rail: string[];
  hidden: string[];
}

/** The tools sharing one rail slot, by slot id (the flyout menus of tool-rail.tsx, in their order). */
export const SLOT_MEMBERS: Readonly<Record<string, readonly string[]>> = {
  "slot:lines": ["line", "arrow", "polyline", "polygon", "arc", "dimension"],
  "slot:clouds": ["cloud", "cloudplus"],
  "slot:text": ["text", "callout", "typewriter", "note", "textcloud", "inserttext", "link"],
  "slot:textmark": ["underline", "strikethrough", "texthighlight", "squiggly", "replacetext", "selecttext", "edittext"],
  "slot:measure": ["length", "polylength", "area", "count", "angle", "radius", "diameter", "fill"],
  "slot:cover": ["whiteout", "whiteoutpolygon", "eraser"],
};

/** Today's toolbar and rail, item by item: the layout of a user who changed nothing. */
export const DEFAULT_LAYOUT: Readonly<ToolLayout> = Object.freeze({
  toolbar: [
    "new",
    "open",
    "save",
    "print",
    "sep:t1",
    "undo",
    "redo",
    "sep:t2",
    "cut",
    "copy",
    "paste",
    "delete",
    "format-painter",
    "sep:t3",
    "summary",
    "sep:t4",
    "zoom-out",
    "zoom-in",
    "fit-page",
    "fit-width",
    "rotate-ccw",
    "rotate-cw",
  ],
  rail: [
    "select",
    "pan",
    "zoom",
    "snapshot",
    "capture",
    "selectarea",
    // Founder 2026-12-30 (the rail in two columns): an even number between separators, so every row is full.
    "sep:r1",
    "slot:lines",
    "rectangle",
    "ellipse",
    "slot:clouds",
    "slot:text",
    "slot:textmark",
    "pen",
    "highlight",
    "image",
    "attachment",
    "stamp",
    "revision",
    "sep:r3",
    "slot:measure",
    "slot:cover",
    "legend",
    "sprinkler-zone",
  ],
  hidden: [],
}) as Readonly<ToolLayout>;

/** The rail's default until 2026-12-30: one column, single tools between separators. */
const FORMER_RAIL: readonly string[] =
  "select pan zoom snapshot capture selectarea sep:r1 slot:lines sep:r2 rectangle ellipse slot:clouds slot:text slot:textmark pen highlight image attachment stamp revision legend sep:r3 slot:measure sep:r4 slot:cover sep:r5 sprinkler-zone".split(" ");

/** Select is always on the screen: with every tool hidden there would be no way back. */
export const ALWAYS_SHOWN = "select";

const SEPARATOR = /^sep:[a-z0-9]{1,16}$/;
export const isSeparator = (id: string): boolean => SEPARATOR.test(id);

/** Every item a layout may place (separators aside). */
export const LAYOUT_ITEMS: ReadonlySet<string> = new Set([...DEFAULT_LAYOUT.toolbar, ...DEFAULT_LAYOUT.rail].filter((id) => !isSeparator(id)));
/** Every id `hidden` may hold: the items and the tools inside the slots. */
const HIDEABLE: ReadonlySet<string> = new Set([...LAYOUT_ITEMS, ...Object.values(SLOT_MEMBERS).flat()]);

export const MAX_SEPARATORS = 40;

/** The slot holding `tool`, or null. */
export function slotOf(tool: string): string | null {
  for (const [slot, members] of Object.entries(SLOT_MEMBERS)) if (members.includes(tool)) return slot;
  return null;
}

export function defaultLayout(): ToolLayout {
  return { toolbar: [...DEFAULT_LAYOUT.toolbar], rail: [...DEFAULT_LAYOUT.rail], hidden: [] };
}

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);

/**
 * A usable layout from anything stored (an older version, another browser, a
 * hand-edited value): unknown ids and repeats are dropped, Select cannot be
 * hidden, and an item the layout does not know yet (a tool added since) is put
 * where it is by default, after the item it follows there.
 */
export function normalizeLayout(raw: unknown): ToolLayout {
  if (!raw || typeof raw !== "object") return defaultLayout();
  const value = raw as Record<string, unknown>;
  if (!Array.isArray(value.toolbar) || !Array.isArray(value.rail)) return defaultLayout();
  const seen = new Set<string>();
  let separators = 0;
  const keep = (id: string) => {
    if (seen.has(id)) return false;
    if (isSeparator(id)) {
      if (separators >= MAX_SEPARATORS) return false;
      separators += 1;
    } else if (!LAYOUT_ITEMS.has(id)) return false;
    seen.add(id);
    return true;
  };
  const layout: ToolLayout = {
    toolbar: strings(value.toolbar).filter(keep),
    rail: strings(value.rail).filter(keep),
    hidden: [...new Set(strings(value.hidden))].filter((id) => HIDEABLE.has(id) && id !== ALWAYS_SHOWN),
  };
  for (const surface of SURFACES) {
    const defaults = DEFAULT_LAYOUT[surface];
    defaults.forEach((id, index) => {
      if (isSeparator(id) || seen.has(id)) return;
      seen.add(id);
      const list = layout[surface];
      let at = 0;
      for (let i = index - 1; i >= 0; i--) {
        const found = list.indexOf(defaults[i]);
        if (found >= 0) {
          at = found + 1;
          break;
        }
      }
      list.splice(at, 0, id);
    });
  }
  // A rail nobody rearranged, stored with a change elsewhere: it follows the default.
  if (layout.rail.length === FORMER_RAIL.length && layout.rail.every((id, i) => id === FORMER_RAIL[i])) layout.rail = [...DEFAULT_LAYOUT.rail];
  return layout;
}

export function sameLayout(a: ToolLayout, b: ToolLayout): boolean {
  const same = (x: string[], y: string[]) => x.length === y.length && x.every((v, i) => v === y[i]);
  return same(a.toolbar, b.toolbar) && same(a.rail, b.rail) && same([...a.hidden].sort(), [...b.hidden].sort());
}

export function surfaceOf(layout: ToolLayout, id: string): Surface | null {
  for (const surface of SURFACES) if (layout[surface].includes(id)) return surface;
  return null;
}

/** Moves `id` to `index` of `surface` (an index into the list without `id`). */
export function moveItem(layout: ToolLayout, id: string, surface: Surface, index: number): ToolLayout {
  const from = surfaceOf(layout, id);
  if (!from) return layout;
  const next: ToolLayout = { toolbar: layout.toolbar.filter((v) => v !== id), rail: layout.rail.filter((v) => v !== id), hidden: [...layout.hidden] };
  const list = next[surface];
  list.splice(Math.max(0, Math.min(index, list.length)), 0, id);
  return next;
}

/** One step towards the start (-1) or the end (+1) of its surface, past hidden items (they do not show). */
export function stepItem(layout: ToolLayout, id: string, direction: -1 | 1, shownOnly = true): ToolLayout {
  const surface = surfaceOf(layout, id);
  if (!surface) return layout;
  const list = layout[surface];
  const hidden = new Set(layout.hidden);
  const at = list.indexOf(id);
  let target = at + direction;
  while (shownOnly && target >= 0 && target < list.length && hidden.has(list[target])) target += direction;
  if (target < 0 || target >= list.length) return layout;
  const rest = list.filter((v) => v !== id);
  // Before the neighbour when moving up, after it when moving down.
  const neighbour = rest.indexOf(list[target]);
  return moveItem(layout, id, surface, direction < 0 ? neighbour : neighbour + 1);
}

/** Moves `id` to the end of the other surface. */
export function switchSurface(layout: ToolLayout, id: string): ToolLayout {
  const from = surfaceOf(layout, id);
  if (!from) return layout;
  const to: Surface = from === "toolbar" ? "rail" : "toolbar";
  return moveItem(layout, id, to, layout[to].length);
}

export function setHidden(layout: ToolLayout, id: string, hidden: boolean): ToolLayout {
  if (id === ALWAYS_SHOWN || !HIDEABLE.has(id)) return layout;
  const rest = layout.hidden.filter((v) => v !== id);
  return { ...layout, hidden: hidden ? [...rest, id] : rest };
}

export function addSeparator(layout: ToolLayout, surface: Surface, index = layout[surface].length): ToolLayout {
  const used = new Set([...layout.toolbar, ...layout.rail].filter(isSeparator));
  if (used.size >= MAX_SEPARATORS) return layout;
  let n = 1;
  while (used.has(`sep:u${n}`)) n += 1;
  const list = [...layout[surface]];
  list.splice(Math.max(0, Math.min(index, list.length)), 0, `sep:u${n}`);
  return { ...layout, [surface]: list };
}

export function removeSeparator(layout: ToolLayout, id: string): ToolLayout {
  if (!isSeparator(id)) return layout;
  return { ...layout, toolbar: layout.toolbar.filter((v) => v !== id), rail: layout.rail.filter((v) => v !== id) };
}

/** A slot's tools on the screen, in their order. */
export function shownMembers(layout: ToolLayout, slot: string): string[] {
  const hidden = new Set(layout.hidden);
  return (SLOT_MEMBERS[slot] ?? []).filter((id) => !hidden.has(id));
}

/** Whether `id` shows: not hidden, and for a slot at least one of its tools shows. */
export function isShown(layout: ToolLayout, id: string): boolean {
  if (layout.hidden.includes(id)) return false;
  return id in SLOT_MEMBERS ? shownMembers(layout, id).length > 0 : true;
}

/**
 * What a surface shows, in order: shown items, and separators only between two
 * of them (none first, last or twice in a row). With `keepSeparators` (while
 * rearranging) every separator stays, so it can be moved or removed.
 */
export function shownItems(layout: ToolLayout, surface: Surface, keepSeparators = false): string[] {
  const items = layout[surface].filter((id) => (isSeparator(id) ? true : isShown(layout, id)));
  if (keepSeparators) return items;
  const out: string[] = [];
  for (const id of items) {
    if (isSeparator(id)) {
      if (out.length > 0 && !isSeparator(out[out.length - 1])) out.push(id);
    } else out.push(id);
  }
  while (out.length > 0 && isSeparator(out[out.length - 1])) out.pop();
  return out;
}
