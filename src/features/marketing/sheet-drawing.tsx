import type { CSSProperties, ReactNode } from "react";

// The example drawing sheet on the landing page: a small office floor plan in
// its own units (50 units = 1 m, so 1:100 reads as millimetres in the
// dimension string), plus the three markup layers drawn over it. Pure SVG, no
// script: the landing's tab strip only says which layer is on.

export const SHEET_W = 1200;
export const SHEET_H = 720;

type Seg = [number, number, number, number];

// Exterior walls, with the entry left open on the west side.
const EXTERIOR: Seg[] = [
  [120, 120, 900, 120],
  [900, 120, 900, 600],
  [900, 600, 120, 600],
  [120, 600, 120, 385],
  [120, 345, 120, 120],
];

// Partitions, with door openings left out.
const INTERIOR: Seg[] = [
  [120, 330, 270, 330],
  [310, 330, 480, 330],
  [520, 330, 600, 330],
  [640, 330, 900, 330],
  [120, 400, 200, 400],
  [320, 400, 660, 400],
  [700, 400, 820, 400],
  [856, 400, 900, 400],
  [330, 120, 330, 330],
  [540, 120, 540, 330],
  [620, 400, 620, 600],
  [780, 400, 780, 600],
];

// Doors: the leaf as a line and its swing as an arc.
const DOORS: { leaf: Seg; swing: string }[] = [
  { leaf: [270, 330, 270, 290], swing: "M270 290A40 40 0 0 1 310 330" },
  { leaf: [480, 330, 480, 290], swing: "M480 290A40 40 0 0 1 520 330" },
  { leaf: [600, 330, 600, 290], swing: "M600 290A40 40 0 0 1 640 330" },
  { leaf: [660, 400, 660, 440], swing: "M660 440A40 40 0 0 0 700 400" },
  { leaf: [820, 400, 820, 436], swing: "M820 436A36 36 0 0 0 856 400" },
  { leaf: [120, 345, 160, 345], swing: "M160 345A40 40 0 0 1 120 385" },
];

// Windows in the exterior walls: [x1, x2] on the top (y 120) or bottom (y 600) wall.
const WINDOWS: { y: number; x1: number; x2: number }[] = [
  { y: 120, x1: 170, x2: 285 },
  { y: 120, x1: 380, x2: 495 },
  { y: 120, x1: 620, x2: 840 },
  { y: 600, x1: 180, x2: 330 },
  { y: 600, x1: 420, x2: 560 },
];

const GRID_X: [string, number][] = [
  ["A", 120],
  ["B", 380],
  ["C", 640],
  ["D", 900],
];
const GRID_Y: [string, number][] = [
  ["1", 120],
  ["2", 360],
  ["3", 600],
];

/** Ceiling lights: the estimator's count. */
export const LIGHTS: [number, number][] = [
  [170, 170],
  [280, 170],
  [170, 280],
  [280, 280],
  [380, 170],
  [490, 170],
  [380, 280],
  [490, 280],
  [200, 445],
  [330, 445],
  [460, 445],
  [570, 445],
];

const ROOMS: { name: string; x: number; y: number }[] = [
  { name: "Office 1", x: 225, y: 232 },
  { name: "Office 2", x: 435, y: 232 },
  { name: "Meeting", x: 840, y: 300 },
  { name: "Corridor", x: 230, y: 372 },
  { name: "Open plan", x: 290, y: 586 },
  { name: "Kitchen", x: 700, y: 510 },
  { name: "WC", x: 840, y: 480 },
];

function line([x1, y1, x2, y2]: Seg, className: string, key?: string | number) {
  return <line key={key} className={className} x1={x1} y1={y1} x2={x2} y2={y2} />;
}

/** A revision cloud around a rectangle: outward bumps, drawn clockwise. */
export function cloudPath(x: number, y: number, w: number, h: number, bump = 22): string {
  const nx = Math.max(1, Math.round(w / bump));
  const ny = Math.max(1, Math.round(h / bump));
  const sx = w / nx;
  const sy = h / ny;
  const arc = (r: number, dx: number, dy: number) => `a${r.toFixed(1)} ${r.toFixed(1)} 0 0 1 ${dx.toFixed(1)} ${dy.toFixed(1)}`;
  const parts = [`M${x} ${y}`];
  for (let i = 0; i < nx; i++) parts.push(arc(sx * 0.62, sx, 0));
  for (let i = 0; i < ny; i++) parts.push(arc(sy * 0.62, 0, sy));
  for (let i = 0; i < nx; i++) parts.push(arc(sx * 0.62, -sx, 0));
  for (let i = 0; i < ny; i++) parts.push(arc(sy * 0.62, 0, -sy));
  return `${parts.join("")}Z`;
}

/** The plan, its grid, dimensions and title block: what every layer sits on. */
export function SheetBase({ revision }: { revision: string }) {
  return (
    <g className="lp-base">
      <rect className="lp-paper" x={0} y={0} width={SHEET_W} height={SHEET_H} />
      <rect className="lp-border" x={16} y={16} width={SHEET_W - 32} height={SHEET_H - 32} />

      <g className="lp-gridlines">
        {GRID_X.map(([, x]) => line([x, 66, x, 646], "", `gx${x}`))}
        {GRID_Y.map(([, y]) => line([66, y, 946, y], "", `gy${y}`))}
      </g>
      <g className="lp-bubbles">
        {GRID_X.map(([k, x]) => (
          <g key={k}>
            <circle cx={x} cy={52} r={14} />
            <text x={x} y={57} textAnchor="middle">
              {k}
            </text>
          </g>
        ))}
        {GRID_Y.map(([k, y]) => (
          <g key={k}>
            <circle cx={52} cy={y} r={14} />
            <text x={52} y={y + 5} textAnchor="middle">
              {k}
            </text>
          </g>
        ))}
      </g>

      <g className="lp-dims">
        {line([120, 94, 900, 94], "")}
        {GRID_X.map(([, x]) => line([x - 5, 99, x + 5, 89], "", `t${x}`))}
        {GRID_X.slice(1).map(([, x], i) => (
          <text key={x} x={(GRID_X[i][1] + x) / 2} y={86} textAnchor="middle">
            5200
          </text>
        ))}
      </g>

      <g className="lp-furniture">
        <rect x={650} y={190} width={150} height={70} />
        <rect x={160} y={480} width={120} height={56} />
        <rect x={300} y={480} width={120} height={56} />
        <rect x={630} y={566} width={140} height={28} />
        <ellipse cx={840} cy={560} rx={13} ry={17} />
        <rect x={827} y={580} width={26} height={12} />
        {LIGHTS.map(([x, y]) => (
          <g key={`${x},${y}`} className="lp-light">
            <circle cx={x} cy={y} r={7} />
            {line([x - 5, y - 5, x + 5, y + 5], "")}
            {line([x - 5, y + 5, x + 5, y - 5], "")}
          </g>
        ))}
      </g>

      <g className="lp-walls-int">{INTERIOR.map((s, i) => line(s, "", i))}</g>
      <g className="lp-walls-ext">{EXTERIOR.map((s, i) => line(s, "", i))}</g>
      <g className="lp-windows">
        {WINDOWS.map(({ y, x1, x2 }) => (
          <g key={`${y},${x1}`}>
            <rect x={x1} y={y - 5} width={x2 - x1} height={10} />
            {line([x1, y - 2, x2, y - 2], "")}
            {line([x1, y + 2, x2, y + 2], "")}
          </g>
        ))}
      </g>
      <g className="lp-doors">
        {DOORS.map(({ leaf, swing }, i) => (
          <g key={i}>
            {line(leaf, "")}
            <path d={swing} />
          </g>
        ))}
      </g>

      <g className="lp-rooms">
        {ROOMS.map((r) => (
          <text key={r.name} x={r.x} y={r.y} textAnchor="middle">
            {r.name}
          </text>
        ))}
      </g>

      <TitleBlock revision={revision} />
    </g>
  );
}

function TitleBlock({ revision }: { revision: string }) {
  return (
    <g className="lp-tb">
      <rect className="lp-tb-frame" x={1000} y={16} width={184} height={688} />
      <text className="lp-tb-project" x={1016} y={58}>
        Harbour Street
      </text>
      <text className="lp-tb-project" x={1016} y={82}>
        Offices
      </text>
      <text className="lp-tb-small" x={1016} y={108}>
        Fit-out, level 1
      </text>
      {line([1000, 132, 1184, 132], "lp-tb-rule")}
      <text className="lp-tb-small" x={1016} y={162}>
        Ground floor plan
      </text>
      <text className="lp-tb-small" x={1016} y={186}>
        Scale 1:100
      </text>
      {line([1000, 470, 1184, 470], "lp-tb-rule")}
      <text className="lp-tb-small" x={1016} y={496}>
        A
      </text>
      <text className="lp-tb-small" x={1044} y={496}>
        Preliminary
      </text>
      <text className="lp-tb-small" x={1016} y={520}>
        B
      </text>
      <text className="lp-tb-small" x={1044} y={520}>
        For review
      </text>
      {line([1000, 590, 1184, 590], "lp-tb-rule")}
      <text className="lp-tb-number" x={1016} y={650}>
        A-101
      </text>
      <text className="lp-tb-small" x={1016} y={684}>
        Revision
      </text>
      <text className="lp-tb-rev" x={1168} y={684} textAnchor="end">
        {revision}
      </text>
    </g>
  );
}

// A delay for one animated part, in ms, as the CSS custom property --d.
function d(ms: number): CSSProperties {
  return { "--d": `${ms}ms` } as CSSProperties;
}

function Tag({ x, y, w, children, delay }: { x: number; y: number; w: number; children: ReactNode; delay: number }) {
  return (
    <g className="lp-tag" data-a="rise" style={d(delay)}>
      <rect x={x - w / 2} y={y - 15} width={w} height={26} />
      <text x={x} y={y + 3} textAnchor="middle">
        {children}
      </text>
    </g>
  );
}

// The count markers arrive as one wave: gaps that shrink as it goes, never a metronome.
function countDelay(i: number): number {
  let t = 640;
  for (let k = 0; k < i; k++) t += Math.round(62 * Math.pow(0.84, k));
  return t;
}

/** Estimators: highlighted areas, a length along the partitions and a count of the lights. */
export function TakeoffLayer() {
  return (
    <g className="lp-mk lp-mk-takeoff">
      <rect className="lp-area" data-a="sweep" style={d(120)} x={124} y={404} width={492} height={192} />
      <rect className="lp-area" data-a="sweep" style={d(240)} x={544} y={124} width={352} height={202} />
      <path className="lp-run" data-a="draw" style={d(380)} pathLength={1} d="M330 124V330H540V124" />
      {LIGHTS.map(([x, y], i) => (
        <g key={`${x},${y}`} className="lp-count" data-a="pop" style={d(countDelay(i))}>
          <circle cx={x} cy={y} r={14} />
          <text x={x} y={y + 5} textAnchor="middle">
            {i + 1}
          </text>
        </g>
      ))}
      <Tag x={500} y={505} w={104} delay={660}>
        40.0 m²
      </Tag>
      <Tag x={720} y={160} w={104} delay={760}>
        30.2 m²
      </Tag>
      <Tag x={435} y={356} w={92} delay={900}>
        12.4 m
      </Tag>
    </g>
  );
}

/** Project managers: clouds with comments, and a stamp. */
export function ReviewLayer() {
  return (
    <g className="lp-mk lp-mk-review">
      <path className="lp-cloud" data-a="draw" style={d(80)} pathLength={1} d={cloudPath(566, 286, 118, 88)} />
      <line className="lp-leader" data-a="draw" style={d(620)} pathLength={1} x1={712} y1={356} x2={688} y2={340} />
      <g className="lp-callout" data-a="rise" style={d(700)}>
        <rect x={712} y={340} width={178} height={50} />
        <text x={722} y={360}>
          Swing this door out.
        </text>
        <text x={722} y={381}>
          Check with client.
        </text>
      </g>
      <path className="lp-cloud" data-a="draw" style={d(300)} pathLength={1} d={cloudPath(792, 418, 96, 172)} />
      <line className="lp-leader" data-a="draw" style={d(820)} pathLength={1} x1={918} y1={500} x2={894} y2={500} />
      <g className="lp-callout" data-a="rise" style={d(880)}>
        <rect x={918} y={476} width={72} height={50} />
        <text x={927} y={496}>
          Add grab
        </text>
        <text x={927} y={517}>
          rail.
        </text>
      </g>
      <g transform="rotate(-4 240 660)">
        <g className="lp-stamp" data-a="stamp" style={d(1040)}>
          <rect x={140} y={630} width={200} height={60} />
          <rect x={145} y={635} width={190} height={50} />
          <text className="lp-stamp-word" x={240} y={664} textAnchor="middle">
            REVIEWED
          </text>
          <text className="lp-stamp-meta" x={240} y={680} textAnchor="middle">
            J. Park, 9 Dec 2026
          </text>
        </g>
      </g>
    </g>
  );
}

/** Designers: text fixed in place, part of the drawing copied, the title block revised. */
export function EditLayer() {
  return (
    <g className="lp-mk lp-mk-edit">
      <rect className="lp-whiteout" data-a="sweep" style={d(80)} x={392} y={214} width={88} height={26} />
      <text className="lp-new-text" data-a="type" style={d(360)} x={435} y={232} textAnchor="middle">
        Quiet room
      </text>
      <rect className="lp-edit-box" data-a="rise" style={d(860)} x={384} y={210} width={102} height={32} />

      <rect className="lp-select" data-a="rise" style={d(160)} x={642} y={182} width={166} height={86} />
      <g className="lp-copy" data-a="move" style={d(420)}>
        <rect x={450} y={462} width={150} height={70} />
      </g>

      <g data-a="type" style={d(940)}>
        <text className="lp-new-text lp-tb-small" x={1016} y={544}>
          C
        </text>
        <text className="lp-new-text lp-tb-small" x={1044} y={544}>
          For consent
        </text>
      </g>
      <rect className="lp-whiteout" data-a="sweep" style={d(1180)} x={1140} y={664} width={36} height={28} />
      <text className="lp-new-text lp-tb-rev" data-a="type" style={d(1300)} x={1168} y={684} textAnchor="end">
        C
      </text>
    </g>
  );
}
