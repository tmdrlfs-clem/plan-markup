"use client";

import { type KeyboardEvent, useRef, useState } from "react";
import { EditLayer, ReviewLayer, SHEET_H, SHEET_W, SheetBase, TakeoffLayer } from "./sheet-drawing";

// The landing hero: one drawing sheet and the three jobs people do on it. Each
// tab turns on its markup layer, which draws itself in (CSS, landing.css); the
// first plays on load. The panel under the sheet is the list the app keeps.

type Job = {
  id: "takeoff" | "review" | "edit";
  name: string;
  who: string;
  says: string;
  alt: string;
  panel: string;
  rows: [string, string, string][];
};

export const JOBS: Job[] = [
  {
    id: "takeoff",
    name: "Takeoff",
    who: "for estimators",
    says: "Count fittings, measure runs and areas, and keep the totals as you go. The list exports to CSV.",
    alt: "The floor plan with two rooms highlighted and measured, a length along the partitions and twelve ceiling lights counted",
    panel: "Measurements",
    rows: [
      ["Area", "Open plan, Meeting", "70.2 m²"],
      ["Count", "Ceiling lights", "12"],
      ["Length", "Office partitions", "12.4 m"],
    ],
  },
  {
    id: "review",
    name: "Review",
    who: "for project managers",
    says: "Cloud what needs to change, say why, and stamp the sheet. Every markup carries a status.",
    alt: "The floor plan with two revision clouds and their comments, and a Reviewed stamp",
    panel: "Markups",
    rows: [
      ["Cloud", "Swing this door out", "Accepted"],
      ["Cloud", "Add grab rail", "Completed"],
      ["Stamp", "Reviewed", "J. Park"],
    ],
  },
  {
    id: "edit",
    name: "Edit",
    who: "for designers",
    says: "Fix the text on the sheet itself, copy part of the drawing to where it is needed, and revise the title block.",
    alt: "The floor plan with a room renamed, a table copied into the open plan and the title block revised to C",
    panel: "Changes",
    rows: [
      ["Text", "Office 2 is now Quiet room", "Edited"],
      ["Copy", "Meeting table into Open plan", "Pasted"],
      ["Title block", "Revision C, For consent", "Edited"],
    ],
  },
];

export function SheetDemo() {
  const [active, setActive] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const job = JOBS[active];

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const last = JOBS.length - 1;
    const next =
      e.key === "ArrowRight" ? (active === last ? 0 : active + 1)
      : e.key === "ArrowLeft" ? (active === 0 ? last : active - 1)
      : e.key === "Home" ? 0
      : e.key === "End" ? last
      : null;
    if (next === null) return;
    e.preventDefault();
    setActive(next);
    tabs.current[next]?.focus();
  }

  return (
    <div className="lp-demo" data-job={job.id}>
      <div className="lp-tabs" role="tablist" aria-label="Jobs on a drawing" onKeyDown={onKeyDown}>
        {JOBS.map((j, i) => (
          <button
            key={j.id}
            ref={(el) => {
              tabs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`lp-tab-${j.id}`}
            aria-selected={i === active}
            aria-controls="lp-sheet"
            tabIndex={i === active ? 0 : -1}
            className="lp-tab"
            onClick={() => setActive(i)}
          >
            <span className="lp-tab-name">{j.name}</span>
            <span className="lp-tab-who">{j.who}</span>
          </button>
        ))}
        <span className="lp-file" aria-hidden="true">
          Harbour Street Offices, A-101.pdf
        </span>
        <span className="lp-tab-bar" aria-hidden="true" />
      </div>

      <div className="lp-canvas" id="lp-sheet" role="tabpanel" tabIndex={0} aria-labelledby={`lp-tab-${job.id}`}>
        <svg className="lp-sheet" viewBox={`0 0 ${SHEET_W} ${SHEET_H}`} role="img" aria-label={job.alt}>
          <SheetBase revision="B" />
          <g className={job.id === "takeoff" ? "lp-layer is-on" : "lp-layer"}>
            <TakeoffLayer />
          </g>
          <g className={job.id === "review" ? "lp-layer is-on" : "lp-layer"}>
            <ReviewLayer />
          </g>
          <g className={job.id === "edit" ? "lp-layer is-on" : "lp-layer"}>
            <EditLayer />
          </g>
        </svg>
      </div>

      <div className="lp-panel">
        <p className="lp-panel-says">{job.says}</p>
        <table className="lp-list" key={job.id}>
          <caption>{job.panel}</caption>
          <tbody>
            {job.rows.map(([kind, what, value]) => (
              <tr key={what}>
                <th scope="row">{kind}</th>
                <td>{what}</td>
                <td className="lp-list-value">{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
