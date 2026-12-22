// The hoses and branches that join heads to the pipes beside them (founder 2026-12-23): worked out
// from the page's pipes and heads (core/sprinkler/connections), painted under the markups and added
// to an export or print. They are not stored, picked or listed.
import type { Markup } from "@/core/schema/markup";
import { connectionMarkups, connectionsOf } from "@/core/sprinkler/connections";
import { isHead, type HeadMarkup } from "@/core/sprinkler/heads";
import { isPipe, type PipeMarkup, type ScaleOf } from "@/core/sprinkler/pipes";

/** The last result (they are asked for again on every repaint). */
let last: { inputs: readonly unknown[]; out: Markup[] } | null = null;

/** The connections on the pages of `markups`. `to`: only those of the pipe with this id (one being drawn). */
export function connectionMarkupsOf(markups: readonly Markup[], scaleOf: ScaleOf, to?: string): Markup[] {
  const pages = new Map<string, { pipes: PipeMarkup[]; heads: HeadMarkup[] }>();
  let joins = false;
  for (const m of markups) {
    if (!isPipe(m) && !isHead(m)) continue;
    let page = pages.get(m.pageId);
    if (!page) pages.set(m.pageId, (page = { pipes: [], heads: [] }));
    if (isPipe(m)) {
      page.pipes.push(m);
      joins ||= m.pipe.connect !== undefined;
    } else page.heads.push(m);
  }
  if (!joins) return [];
  const scales = [...pages].map(([id, page]) => ({ page, scale: scaleOf(id) }));
  const inputs = scales.flatMap(({ page, scale }) => [scale?.x, scale?.y, ...page.pipes, ...page.heads]);
  if (to === undefined && last && last.inputs.length === inputs.length && last.inputs.every((v, i) => v === inputs[i])) return last.out;
  const out: Markup[] = [];
  for (const { page, scale } of scales) {
    if (!scale) continue;
    const found = connectionsOf(page.pipes, page.heads, scale);
    out.push(...connectionMarkups(to === undefined ? found : found.filter((c) => c.pipe.id === to), scale, out.length));
  }
  if (to === undefined) last = { inputs, out };
  return out;
}
