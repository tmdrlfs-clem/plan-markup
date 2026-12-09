import type { ReactNode } from "react";

// A Tool Chest panel as a picture: a company set of fire protection symbols
// and a personal set. Static.

function Tile({ name, children }: { name: string; children: ReactNode }) {
  return (
    <li className="lp-tool">
      <svg viewBox="0 0 48 48" aria-hidden="true">
        {children}
      </svg>
      <span>{name}</span>
    </li>
  );
}

export function ToolChestArt() {
  return (
    <div className="lp-chest" role="img" aria-label="The Tool Chest with a company set of fire protection symbols and a personal set of markups">
      <div className="lp-chest-head">Tool Chest</div>
      <div className="lp-chest-set">
        <p className="lp-chest-name">
          Fire protection <span>Published by your company</span>
        </p>
        <ul className="lp-tools">
          <Tile name="Pendent">
            <circle className="lp-sym-red" cx={24} cy={24} r={11} />
            <path className="lp-sym-red" d="M17 24H31M24 17V31" />
          </Tile>
          <Tile name="Sidewall">
            <path className="lp-sym-red" d="M13 30A11 11 0 0 1 35 30Z" />
            <path className="lp-sym-red" d="M24 21V30" />
          </Tile>
          <Tile name="Extinguisher">
            <rect className="lp-sym-red-fill" x={16} y={13} width={16} height={22} />
            <text className="lp-sym-text" x={24} y={28} textAnchor="middle">
              FE
            </text>
          </Tile>
          <Tile name="Hose reel">
            <circle className="lp-sym-red" cx={24} cy={24} r={11} />
            <text className="lp-sym-text lp-sym-text-red" x={24} y={28} textAnchor="middle">
              HR
            </text>
          </Tile>
          <Tile name="Smoke detector">
            <circle className="lp-sym-ink" cx={24} cy={24} r={11} />
            <text className="lp-sym-text lp-sym-text-ink" x={24} y={28} textAnchor="middle">
              S
            </text>
          </Tile>
          <Tile name="Exit sign">
            <rect className="lp-sym-green" x={10} y={17} width={28} height={14} />
            <text className="lp-sym-text lp-sym-text-green" x={24} y={28} textAnchor="middle">
              EXIT
            </text>
          </Tile>
        </ul>
      </div>
      <div className="lp-chest-set">
        <p className="lp-chest-name">
          My tools <span>Only you</span>
        </p>
        <ul className="lp-tools">
          <Tile name="Revision cloud">
            <path className="lp-sym-red" d="M12 30a4 4 0 0 1 0-8a5 5 0 0 1 8-5a5 5 0 0 1 9 0a5 5 0 0 1 7 5a4 4 0 0 1 0 8Z" />
          </Tile>
          <Tile name="Light count">
            <circle className="lp-sym-amber" cx={24} cy={24} r={11} />
            <text className="lp-sym-text lp-sym-text-amber" x={24} y={28} textAnchor="middle">
              1
            </text>
          </Tile>
          <Tile name="Approved">
            <rect className="lp-sym-blue" x={8} y={16} width={32} height={16} />
            <text className="lp-sym-text lp-sym-text-blue lp-sym-small" x={24} y={27} textAnchor="middle">
              OK
            </text>
          </Tile>
        </ul>
      </div>
    </div>
  );
}
