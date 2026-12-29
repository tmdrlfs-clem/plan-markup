// The pictures of the four ways to design (founder 2026-12-30). Each is the same ceiling, drawn in the
// way it shows and in the drawing's own colours and symbols, so what differs between two pictures is
// what differs between the ways. To scale: a room 13.8 m wide, cut off below, ELH heads 4.6 m apart and
// 2.3 m off the walls, 57.5 mm to a unit. Only the heads are larger than life. Low enough for all four
// to be seen at once. Hidden from screen readers: the name and line of each say the same.
import type { ReactNode } from "react";

import { CONNECTION_STYLE } from "@/core/sprinkler/connections";
import { HEAD_DIMENSION_STYLE } from "@/core/sprinkler/dimensions";
import { EXPOSED_HEAD_SYMBOL, HEAD_SYMBOL, crossOutline } from "@/core/sprinkler/head-symbol";
import { HEAD_STYLE } from "@/core/sprinkler/heads";
import { PIPE_STYLE } from "@/core/sprinkler/pipes";
import type { SprinklerWay } from "@/features/editor";

const RED = HEAD_STYLE.color;
const BLUE = HEAD_DIMENSION_STYLE.color;
/** The drawing underneath: walls, the ceiling grid and its lights. */
const INK = { wall: "#3a4552", poche: "#c3cbd5", grid: "#e4e9ef", light: "#f0f3f7", lightEdge: "#c8d0da" };

const SHEET = { w: 256, h: 72 };
/** The room inside its walls, and where three heads at the maximum spacing go in it. */
const ROOM = { x: 8, y: 8, w: 240, h: SHEET.h - 8 };
const HEADS_X = [48, 128, 208] as const;
const MID = 48;
/** A 1200 x 600 mm ceiling tile. */
const TILE = { w: 1200 / 57.5, h: 600 / 57.5 };
const HEAD_R = 5.6;

function Ceiling() {
  const cols = Array.from({ length: Math.floor(ROOM.w / TILE.w) }, (_, i) => ROOM.x + 4.7 + (i + 0.5) * TILE.w);
  const rows = Array.from({ length: Math.floor(ROOM.h / TILE.h) }, (_, i) => ROOM.y + 3.6 + (i + 0.35) * TILE.h);
  return (
    <>
      <rect width={SHEET.w} height={SHEET.h} fill="#ffffff" />
      <path d={`M3 80V3H253V80H${ROOM.x + ROOM.w}V${ROOM.y}H${ROOM.x}V80Z`} fill={INK.poche} stroke={INK.wall} strokeWidth="0.9" />
      <path d={[...cols.map((x) => `M${x} ${ROOM.y}V${ROOM.y + ROOM.h}`), ...rows.map((y) => `M${ROOM.x} ${y}H${ROOM.x + ROOM.w}`)].join("")} stroke={INK.grid} strokeWidth="0.7" />
      {[cols[1], cols[5], cols[9]].map((x) => (
        <rect key={x} x={x} y={rows[1]} width={TILE.w} height={TILE.h} fill={INK.light} stroke={INK.lightEdge} strokeWidth="0.7" />
      ))}
    </>
  );
}

function Head({ x, y, exposed }: { x: number; y: number; exposed?: boolean }) {
  const symbol = exposed ? EXPOSED_HEAD_SYMBOL : HEAD_SYMBOL;
  const ring = symbol.ring * HEAD_R;
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r={HEAD_R - ring / 2} fill="#ffffff" stroke={RED} strokeWidth={ring} />
      {"dot" in symbol ? (
        <circle r={symbol.dot * HEAD_R} fill={RED} />
      ) : (
        <polygon points={crossOutline(symbol.cross).map((p) => `${(p.x * HEAD_R).toFixed(2)},${(p.y * HEAD_R).toFixed(2)}`).join(" ")} fill={RED} />
      )}
    </g>
  );
}

const Pipe = ({ d, width = 1.8 }: { d: string; width?: number }) => <path d={d} fill="none" stroke={PIPE_STYLE.color} strokeWidth={width} strokeLinecap="round" />;

/** A flexi as the drawing bends it (core/sprinkler/connections): square off the pipe, then round to the head. */
function Flexi({ x, y, pipe, side = 1 }: { x: number; y: number; pipe: number; side?: 1 | -1 }) {
  const tap = x + side * 0.6 * Math.abs(y - pipe);
  return (
    <>
      <path
        d={`M${tap} ${pipe}C${tap} ${pipe + (y - pipe) * 0.75} ${x + (tap - x) * 0.75} ${y} ${x} ${y}`}
        fill="none"
        stroke={CONNECTION_STYLE.color}
        strokeWidth="1.3"
      />
      <circle cx={tap} cy={pipe} r="1.6" fill={PIPE_STYLE.color} />
    </>
  );
}

/** A distance with its arrows, `text` in real mm; `off`: how far its line lies from what it measures, with lines back to it. */
function Distance({ from, to, text, off = 0 }: { from: [number, number]; to: [number, number]; text: string; off?: number }) {
  const upright = from[0] === to[0];
  const [x1, y1, x2, y2] = [from[0], from[1] + off, to[0], to[1] + off];
  const arrow = (x: number, y: number, turn: number) => <path d="M0 0L4 1.4V-1.4Z" fill={BLUE} transform={`translate(${x} ${y}) rotate(${turn})`} />;
  return (
    <g>
      {off ? <path d={`M${from[0]} ${from[1] + 7}V${y1 + 2.5}M${to[0]} ${to[1] + 7}V${y2 + 2.5}`} stroke={BLUE} strokeWidth="0.45" opacity="0.7" /> : null}
      <path d={`M${x1} ${y1}L${x2} ${y2}`} stroke={BLUE} strokeWidth="0.7" />
      {arrow(x1, y1, upright ? 90 : 0)}
      {arrow(x2, y2, upright ? -90 : 180)}
      <text
        x={upright ? x1 + 3 : (x1 + x2) / 2}
        y={upright ? (y1 + y2) / 2 : y1 - 2.6}
        textAnchor={upright ? "start" : "middle"}
        fill={BLUE}
        stroke="#ffffff"
        strokeWidth="2.4"
        paintOrder="stroke"
        fontSize="8.5"
        fontWeight="500"
      >
        {text}
      </text>
    </g>
  );
}

/** The pointer: this is the moment a click is about to land. */
const Pointer = ({ x, y }: { x: number; y: number }) => (
  <path d="M0 0V12.2L3 9.5L5.1 14.2L7.3 13.2L5.2 8.7H9.2Z" transform={`translate(${x} ${y})`} fill="#16181b" stroke="#ffffff" strokeWidth="1" strokeLinejoin="round" />
);

const [A, B, C] = HEADS_X;

const DRAWINGS: Record<SprinklerWay, ReactNode> = {
  // Heads at the maximum spacing: their circles touch each other and the walls.
  heads: (
    <>
      {HEADS_X.map((x) => (
        <circle key={x} cx={x} cy={MID} r="40" fill="#2563c9" fillOpacity="0.07" stroke="#2563c9" strokeOpacity="0.35" strokeWidth="0.7" />
      ))}
      <Distance from={[ROOM.x, MID]} to={[A, MID]} text="2300" />
      <Distance from={[A, MID]} to={[B, MID]} text="4600" />
      <Distance from={[B, MID]} to={[C, MID]} text="4600" />
      <Distance from={[C, MID]} to={[ROOM.x + ROOM.w, MID]} text="2300" />
      <Distance from={[B, ROOM.y]} to={[B, MID]} text="2300" />
      {HEADS_X.map((x) => (
        <Head key={x} x={x} y={MID} />
      ))}
    </>
  ),
  // One by one: two are on, the third is under the pointer.
  flexi: (
    <>
      <Pipe d="M18 18H238" />
      <Flexi x={A} y={44} pipe={18} />
      <Flexi x={B} y={44} pipe={18} />
      <Distance from={[A, 44]} to={[B, 44]} text="4600" off={20} />
      <Head x={A} y={44} />
      <Head x={B} y={44} />
      <g opacity="0.45">
        <Flexi x={C} y={44} pipe={18} />
        <Head x={C} y={44} />
      </g>
      <Pointer x={C + 1} y={45} />
    </>
  ),
  exposed: (
    <>
      <Pipe d="M24 14V80" width={2.6} />
      <Pipe d={`M24 32H${C}`} width={2.6} />
      <Distance from={[A, 32]} to={[B, 32]} text="4600" off={26} />
      <Distance from={[B, 32]} to={[C, 32]} text="4600" off={26} />
      {HEADS_X.map((x) => (
        <Head key={x} x={x} y={32} exposed />
      ))}
    </>
  ),
  // The pipe is on its way: every head it has passed is on it already, the last one not yet.
  auto: (
    <>
      <Flexi x={A} y={18} pipe={40} />
      <Flexi x={A + 40} y={62} pipe={40} />
      <Flexi x={B} y={18} pipe={40} />
      <Flexi x={B + 40} y={62} pipe={40} side={-1} />
      <Pipe d="M18 40H186" />
      <Head x={A} y={18} />
      <Head x={A + 40} y={62} />
      <Head x={B} y={18} />
      <Head x={B + 40} y={62} />
      <Head x={C} y={18} />
      <Pointer x={186} y={40} />
    </>
  ),
};

export function WayPicture({ way, className }: { way: SprinklerWay; className?: string }) {
  return (
    <svg viewBox={`0 0 ${SHEET.w} ${SHEET.h}`} className={className} aria-hidden="true" focusable="false">
      <Ceiling />
      {DRAWINGS[way]}
    </svg>
  );
}
