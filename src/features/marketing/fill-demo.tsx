"use client";

import { type KeyboardEvent, type PointerEvent, useRef, useState } from "react";

// Dynamic fill, as a toy: press and hold inside the room and the fill spreads
// from that point to the walls (a circle growing under the room's clip); let
// go early and it drains away. Once full, the area is shown. 40 units = 1 m.

const ROOM: [number, number][] = [
  [40, 40],
  [360, 40],
  [360, 240],
  [200, 240],
  [200, 160],
  [40, 160],
];
const ROOM_D = `M${ROOM.map(([x, y]) => `${x} ${y}`).join("L")}Z`;
const CENTRE: [number, number] = [150, 100];
const AREA = "32.0 m²";

function inside([x, y]: [number, number]): boolean {
  let hit = false;
  for (let i = 0, j = ROOM.length - 1; i < ROOM.length; j = i++) {
    const [xi, yi] = ROOM[i];
    const [xj, yj] = ROOM[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

// The flood's radius: just past the room's farthest corner from where it starts,
// so it spends its whole time spreading instead of growing off the page.
function reach([x, y]: [number, number]): number {
  return Math.ceil(Math.max(...ROOM.map(([cx, cy]) => Math.hypot(cx - x, cy - y)))) + 8;
}

type State = "idle" | "filling" | "filled";

const SAYS: Record<State, string> = {
  idle: "Press and hold inside the room.",
  filling: "Keep holding while the fill reaches the walls.",
  filled: `${AREA}, from one press. Press again to clear it.`,
};

export function FillDemo() {
  const [state, setState] = useState<State>("idle");
  const [origin, setOrigin] = useState<[number, number]>(CENTRE);
  const svg = useRef<SVGSVGElement>(null);

  function start(at: [number, number]) {
    if (state === "filled") {
      setState("idle");
      return;
    }
    setOrigin(inside(at) ? at : CENTRE);
    // Without motion there is no transition to wait for: the room fills at once.
    const still = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    setState(still ? "filled" : "filling");
  }

  function release() {
    setState((s) => (s === "filling" ? "idle" : s));
  }

  function onPointerDown(e: PointerEvent<HTMLButtonElement>) {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const box = svg.current?.getBoundingClientRect();
    if (!box) return start(CENTRE);
    start([((e.clientX - box.left) / box.width) * 400, ((e.clientY - box.top) / box.height) * 280]);
  }

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    if ((e.key === " " || e.key === "Enter") && !e.repeat) {
      e.preventDefault();
      start(CENTRE);
    }
  }

  function onKeyUp(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key === " " || e.key === "Enter") release();
  }

  return (
    <div className="lp-fill" data-state={state}>
      <button
        type="button"
        className="lp-fill-target"
        aria-label="Fill the room: press and hold"
        aria-describedby="lp-fill-says"
        onPointerDown={onPointerDown}
        onPointerUp={release}
        onPointerCancel={release}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        onContextMenu={(e) => e.preventDefault()}
      >
        <svg ref={svg} viewBox="0 0 400 280" aria-hidden="true">
          <defs>
            <clipPath id="lp-fill-room">
              <path d={ROOM_D} />
            </clipPath>
          </defs>
          <rect className="lp-fill-paper" x={0} y={0} width={400} height={280} />
          <g clipPath="url(#lp-fill-room)">
            <circle
              className="lp-fill-flood"
              cx={origin[0]}
              cy={origin[1]}
              r={reach(origin)}
              onTransitionEnd={(e) => {
                if (e.propertyName === "transform" && state === "filling") setState("filled");
              }}
            />
          </g>
          <path className="lp-fill-walls" d="M40 90V40H360V240H200V160H40V130" />
          <line className="lp-fill-door" x1={40} y1={92} x2={40} y2={128} />
          <path className="lp-fill-swing" d="M40 92L76 92M76 92A36 36 0 0 1 40 128" />
          <g className="lp-fill-tag">
            <rect x={210} y={86} width={104} height={28} />
            <text x={262} y={105} textAnchor="middle">
              {AREA}
            </text>
          </g>
        </svg>
      </button>
      <p id="lp-fill-says" className="lp-demo-says" aria-live="polite">
        {SAYS[state]}
      </p>
    </div>
  );
}
