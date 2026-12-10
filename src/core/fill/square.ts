// Dynamic fill: the traced outline onto the drawing's lines (founder 2026-12-11:
// "rooms are rectangles, rhombuses, triangles"). Framework-free.
//
// A fill's outline is traced along grid cells (core/fill/polygon), so its
// edges sit within about a cell of the walls that stopped it. Each edge that
// runs along a wall (nearly parallel, within `tol` of it, beside it for a fair
// part of its length) is moved onto that wall's line; consecutive edges on the
// same line become one; each corner is where the lines of its two edges meet.
// A room drawn with straight walls comes out with exactly its corners. An edge
// with no wall beside it (a curve, a brushed edge) keeps its traced line. When
// the result does not look like the traced outline (its area off by more than
// a tenth, or it crosses itself) the traced outline is kept.

type Point = { x: number; y: number };

/** Line segments (x1, y1, x2, y2 per segment); `keep` leaves some out (only the walls). */
export type LineSource = { coords: ArrayLike<number>; count: number; keep?: (index: number) => boolean };

/** Edge and wall directions this close are parallel (sin of about 2°). */
const PARALLEL_SIN = 0.035;
/** Corners between lines nearer parallel than this (sin of about 8°) keep the traced point. */
const CORNER_SIN = 0.14;
/** An edge takes a wall's line when the wall runs beside this share of it. */
const MIN_BESIDE = 0.3;
/** Outlines with more corners than this are kept as traced (a curve, not a room). */
const MAX_CORNERS = 400;
/** The area may change by this share at most. */
const MAX_AREA_CHANGE = 0.1;

type Line = { px: number; py: number; dx: number; dy: number; wall: boolean };
type Seg = { ax: number; ay: number; bx: number; by: number; len: number; vx: number; vy: number };

/** Signed area (anticlockwise positive, y up). */
export function ringArea(ring: readonly Point[]): number {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % ring.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

function crosses(a: Point, b: Point, c: Point, d: Point): boolean {
  const o = (p: Point, q: Point, r: Point) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = o(c, d, a);
  const d2 = o(c, d, b);
  const d3 = o(a, b, c);
  const d4 = o(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** True when two edges that do not share a corner cross. */
function selfCrossing(ring: readonly Point[]): boolean {
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (crosses(ring[i], ring[(i + 1) % n], ring[j], ring[(j + 1) % n])) return true;
    }
  }
  return false;
}

/** The walls within reach of the ring (its box grown by `tol`). */
function wallsNear(ring: readonly Point[], sources: readonly LineSource[], tol: number): Seg[] {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of ring) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  x0 -= tol;
  y0 -= tol;
  x1 += tol;
  y1 += tol;
  const out: Seg[] = [];
  for (const { coords, count, keep } of sources) {
    for (let i = 0; i < count; i++) {
      if (keep && !keep(i)) continue;
      const ax = coords[4 * i];
      const ay = coords[4 * i + 1];
      const bx = coords[4 * i + 2];
      const by = coords[4 * i + 3];
      if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 || Math.max(ay, by) < y0 || Math.min(ay, by) > y1) continue;
      const len = Math.hypot(bx - ax, by - ay);
      if (!(len > tol / 2)) continue;
      out.push({ ax, ay, bx, by, len, vx: (bx - ax) / len, vy: (by - ay) / len });
    }
  }
  return out;
}

/** The wall line edge a → b runs along, or its own line. */
function lineOf(a: Point, b: Point, walls: readonly Seg[], tol: number): Line {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const ux = (b.x - a.x) / len;
  const uy = (b.y - a.y) / len;
  const own: Line = { px: a.x, py: a.y, dx: ux, dy: uy, wall: false };
  if (!(len >= 2 * tol)) return own;
  // Walls beside the edge, grouped by their offset from it (pieces of one wall line add up).
  const groups = new Map<number, { score: number; beside: number; best: Seg }>();
  for (const s of walls) {
    if (Math.abs(ux * s.vy - uy * s.vx) > PARALLEL_SIN) continue;
    const da = (a.x - s.ax) * s.vy - (a.y - s.ay) * s.vx;
    const db = (b.x - s.ax) * s.vy - (b.y - s.ay) * s.vx;
    if (Math.abs(da) > tol || Math.abs(db) > tol) continue;
    const t0 = (s.ax - a.x) * ux + (s.ay - a.y) * uy;
    const t1 = (s.bx - a.x) * ux + (s.by - a.y) * uy;
    const beside = Math.min(len, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1));
    if (beside <= 0) continue;
    const offset = (da + db) / 2;
    const key = Math.round(offset / (tol / 2));
    // Nearer walls count for more (a double wall's far line loses to its near one).
    const score = beside * (1 - (0.5 * Math.abs(offset)) / tol);
    const g = groups.get(key);
    if (!g) groups.set(key, { score, beside, best: s });
    else {
      g.score += score;
      g.beside += beside;
      if (s.len > g.best.len) g.best = s;
    }
  }
  let pick: { score: number; beside: number; best: Seg } | null = null;
  for (const g of groups.values()) if (!pick || g.score > pick.score) pick = g;
  if (!pick || pick.beside < MIN_BESIDE * len) return own;
  const s = pick.best;
  const same = ux * s.vx + uy * s.vy >= 0;
  return { px: s.ax, py: s.ay, dx: same ? s.vx : -s.vx, dy: same ? s.vy : -s.vy, wall: true };
}

/** Same wall line (parallel, through each other's point within `tol`). */
function sameLine(l: Line, m: Line, tol: number): boolean {
  if (!l.wall || !m.wall) return false;
  if (Math.abs(l.dx * m.dy - l.dy * m.dx) > PARALLEL_SIN) return false;
  return Math.abs((m.px - l.px) * l.dy - (m.py - l.py) * l.dx) <= tol / 2;
}

/** Where lines l and m meet (null: near parallel). */
function meet(l: Line, m: Line): Point | null {
  const det = l.dx * m.dy - l.dy * m.dx;
  if (Math.abs(det) < CORNER_SIN) return null;
  const t = ((m.px - l.px) * m.dy - (m.py - l.py) * m.dx) / det;
  return { x: l.px + t * l.dx, y: l.py + t * l.dy };
}

/**
 * `ring` (a traced fill outline, user space) with its edges on the walls they run along and its
 * corners where those meet; `tol` is how far (user units) an edge may be from its wall.
 */
export function squareRing(ring: readonly Point[], sources: readonly LineSource[], tol: number): Point[] {
  const n = ring.length;
  if (n < 3 || n > MAX_CORNERS || !(tol > 0)) return [...ring];
  const walls = wallsNear(ring, sources, tol);
  if (walls.length === 0) return [...ring];
  const lines: Line[] = [];
  const starts: Point[] = [];
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    if (a.x === b.x && a.y === b.y) continue;
    const line = lineOf(a, b, walls, tol);
    // An edge on the same wall as the one before it continues it (its corner goes).
    if (lines.length > 0 && sameLine(lines[lines.length - 1], line, tol)) continue;
    lines.push(line);
    starts.push(a);
  }
  if (lines.length > 1 && sameLine(lines[lines.length - 1], lines[0], tol)) {
    // The last edge continues the first: the first edge starts where the last one did.
    lines.shift();
    starts.shift();
    lines.unshift(lines.pop()!);
    starts.unshift(starts.pop()!);
  }
  if (lines.length < 3) return [...ring];
  const out: Point[] = [];
  const reach = 4 * tol;
  for (let i = 0; i < lines.length; i++) {
    const before = lines[(i - 1 + lines.length) % lines.length];
    const traced = starts[i];
    const corner = meet(before, lines[i]);
    out.push(corner && Math.hypot(corner.x - traced.x, corner.y - traced.y) <= reach ? corner : traced);
  }
  const was = Math.abs(ringArea(ring));
  const now = Math.abs(ringArea(out));
  if (!(was > 0) || Math.abs(now - was) / was > MAX_AREA_CHANGE || Math.sign(ringArea(out)) !== Math.sign(ringArea(ring)) || selfCrossing(out)) return [...ring];
  return out;
}
