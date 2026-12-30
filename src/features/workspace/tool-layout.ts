// Customizable tools (founder 2026-11-24): which buttons the Document toolbar
// and the Drawing tools rail show, in what order, and on which of the two.
//
// A layout lists item ids per surface; `hidden` holds the ids of hidden items.
// Hidden items keep their place, so showing one again puts it back where it
// was. Separators are items too ("sep:<id>"), moved and removed like the
// others; the tools between two of them are a group.
//
// Founder 2026-12-30: every tool has its own button (until then several shared
// one, with a menu), in groups; the pointer tools are on the toolbar.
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

export type ToolGroup = { name: string; ids: readonly string[] };

/** The groups of the default layout, in order, with their names (Manage tools shows them). */
export const TOOL_GROUPS: Readonly<Record<Surface, readonly ToolGroup[]>> = {
  toolbar: [
    { name: "File", ids: ["new", "open", "save", "print"] },
    { name: "Undo", ids: ["undo", "redo"] },
    { name: "Select and move", ids: ["select", "pan", "zoom", "snapshot", "capture", "selectarea"] },
    { name: "Edit", ids: ["cut", "copy", "paste", "delete", "format-painter"] },
    { name: "Flatten and colour", ids: ["flatten", "unflatten", "remove-colour"] },
    { name: "Summary", ids: ["summary"] },
    { name: "View", ids: ["zoom-out", "zoom-in", "fit-page", "fit-width", "rotate-ccw", "rotate-cw"] },
  ],
  rail: [
    { name: "Lines", ids: ["line", "arrow", "polyline", "polygon", "arc", "dimension"] },
    { name: "Shapes", ids: ["rectangle", "ellipse", "cloud", "cloudplus"] },
    { name: "Text", ids: ["text", "textcloud", "typewriter", "callout", "note", "link"] },
    { name: "Text in the PDF", ids: ["underline", "strikethrough", "texthighlight", "squiggly", "inserttext", "replacetext", "selecttext", "edittext"] },
    { name: "Pen and white-out", ids: ["pen", "highlight", "whiteout", "whiteoutpolygon", "eraser"] },
    { name: "Insert", ids: ["image", "attachment", "stamp", "revision"] },
    { name: "Measure", ids: ["length", "polylength", "area", "count", "angle", "radius", "diameter", "fill"] },
    { name: "Legend and sprinkler", ids: ["legend", "sprinkler-zone"] },
  ],
};

const grouped = (surface: Surface): string[] => TOOL_GROUPS[surface].flatMap((g, i) => (i === 0 ? [...g.ids] : [`sep:${surface}${i}`, ...g.ids]));

/** The layout of a user who changed nothing. */
export const DEFAULT_LAYOUT: Readonly<ToolLayout> = Object.freeze({ toolbar: grouped("toolbar"), rail: grouped("rail"), hidden: [] }) as Readonly<ToolLayout>;

/** The buttons several tools shared until 2026-12-30, and the toolbar as it was then: stored layouts still have them. */
const FORMER_SLOTS: Readonly<Record<string, readonly string[]>> = {
  "slot:lines": ["line", "arrow", "polyline", "polygon", "arc", "dimension"],
  "slot:clouds": ["cloud", "cloudplus"],
  "slot:text": ["text", "callout", "typewriter", "note", "textcloud", "inserttext", "link"],
  "slot:textmark": ["underline", "strikethrough", "texthighlight", "squiggly", "replacetext", "selecttext", "edittext"],
  "slot:measure": ["length", "polylength", "area", "count", "angle", "radius", "diameter", "fill"],
  "slot:cover": ["whiteout", "whiteoutpolygon", "eraser"],
};
const FORMER_TOOLBAR: readonly string[] =
  "new open save print sep:t1 undo redo sep:t2 cut copy paste delete format-painter sep:t3 summary sep:t4 zoom-out zoom-in fit-page fit-width rotate-ccw rotate-cw".split(" ");

/** Select is always on the screen: with every tool hidden there would be no way back. */
export const ALWAYS_SHOWN = "select";

const SEPARATOR = /^sep:[a-z0-9]{1,16}$/;
export const isSeparator = (id: string): boolean => SEPARATOR.test(id);

/** Every item a layout may place (separators aside). */
export const LAYOUT_ITEMS: ReadonlySet<string> = new Set([...DEFAULT_LAYOUT.toolbar, ...DEFAULT_LAYOUT.rail].filter((id) => !isSeparator(id)));
export const MAX_SEPARATORS = 40;

export function defaultLayout(): ToolLayout {
  return { toolbar: [...DEFAULT_LAYOUT.toolbar], rail: [...DEFAULT_LAYOUT.rail], hidden: [] };
}

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);

/**
 * A layout stored before 2026-12-30: its hidden tools stay hidden, and the rail is the new one (its
 * tools are in groups there). A toolbar the user rearranged is kept, with the groups new to it.
 */
function unbundled(value: { toolbar: string[]; rail: string[]; hidden: string[] }): ToolLayout {
  const expand = (ids: string[]) => ids.flatMap((id) => FORMER_SLOTS[id] ?? [id]);
  const hidden = expand(value.hidden);
  const toolbar = expand(value.toolbar);
  if (toolbar.length === FORMER_TOOLBAR.length && toolbar.every((id, i) => id === FORMER_TOOLBAR[i])) toolbar.splice(0, toolbar.length, ...DEFAULT_LAYOUT.toolbar);
  // A command the user had moved to the rail stays on it, after the tools.
  const commands = expand(value.rail).filter((id) => !isSeparator(id) && FORMER_TOOLBAR.includes(id) && !toolbar.includes(id));
  TOOL_GROUPS.toolbar.forEach((group, i) => {
    const added = group.ids.filter((id) => !FORMER_TOOLBAR.includes(id) && !toolbar.includes(id));
    if (added.length === 0) return;
    const before = TOOL_GROUPS.toolbar.slice(0, i).flatMap((g) => g.ids);
    const at = toolbar.findLastIndex((id) => before.includes(id)) + 1;
    const block = [...(at > 0 && !isSeparator(toolbar[at - 1]) ? [`sep:toolbar${i}`] : []), ...added];
    if (at < toolbar.length && !isSeparator(toolbar[at])) block.push(`sep:toolbar${i}b`);
    toolbar.splice(at, 0, ...block);
  });
  const rail = DEFAULT_LAYOUT.rail.filter((id) => !toolbar.includes(id));
  return { toolbar, rail: commands.length > 0 ? [...rail, "sep:rail0", ...commands] : rail, hidden };
}

/**
 * A usable layout from anything stored (an older version, another browser, a
 * hand-edited value): unknown ids and repeats are dropped, Select cannot be
 * hidden, and an item the layout does not know yet (a tool added since) is put
 * where it is by default, after the item it follows there.
 */
export function normalizeLayout(raw: unknown): ToolLayout {
  if (!raw || typeof raw !== "object") return defaultLayout();
  const given = raw as Record<string, unknown>;
  if (!Array.isArray(given.toolbar) || !Array.isArray(given.rail)) return defaultLayout();
  let value: ToolLayout = { toolbar: strings(given.toolbar), rail: strings(given.rail), hidden: strings(given.hidden) };
  if ([...value.toolbar, ...value.rail].some((id) => id in FORMER_SLOTS)) value = unbundled(value);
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
    toolbar: value.toolbar.filter(keep),
    rail: value.rail.filter(keep),
    hidden: [...new Set(value.hidden)].filter((id) => LAYOUT_ITEMS.has(id) && id !== ALWAYS_SHOWN),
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
  if (id === ALWAYS_SHOWN || !LAYOUT_ITEMS.has(id)) return layout;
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

/** Shows or hides several tools at once (a group's switch in Manage tools). */
export const setAllHidden = (layout: ToolLayout, ids: readonly string[], hidden: boolean): ToolLayout => ids.reduce((l, id) => setHidden(l, id, hidden), layout);

/** A surface's groups: the separator each one starts with (null: none, the first), its name and its tools, hidden ones too. */
export function groupsOf(layout: ToolLayout, surface: Surface): { separator: string | null; name: string; ids: string[] }[] {
  const out: { separator: string | null; ids: string[] }[] = [{ separator: null, ids: [] }];
  for (const id of layout[surface]) {
    if (isSeparator(id)) out.push({ separator: id, ids: [] });
    else out[out.length - 1].ids.push(id);
  }
  const known = SURFACES.flatMap((s) => TOOL_GROUPS[s]);
  return out
    .filter((g) => g.separator !== null || g.ids.length > 0)
    .map((g) => {
      // Named after the default group most of its tools are from.
      const count = (group: ToolGroup) => g.ids.filter((id) => group.ids.includes(id)).length;
      const most = known.reduce((best, group) => (count(group) > count(best) ? group : best));
      return { ...g, name: count(most) > 0 ? most.name : "Empty group" };
    });
}

/**
 * What a surface shows, in order: shown items, and separators only between two
 * of them (none first, last or twice in a row). With `keepSeparators` (while
 * rearranging) every separator stays, so it can be moved or removed.
 */
export function shownItems(layout: ToolLayout, surface: Surface, keepSeparators = false): string[] {
  const items = layout[surface].filter((id) => !layout.hidden.includes(id));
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
