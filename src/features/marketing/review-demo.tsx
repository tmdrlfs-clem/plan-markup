"use client";

import { useState } from "react";

// The Markups list, as a toy: filter by status. The rows are an example set.

type Status = "Accepted" | "Rejected" | "Completed" | "";

export const REVIEW_ROWS: { type: string; comment: string; page: string; author: string; status: Status }[] = [
  { type: "Cloud", comment: "Swing this door out", page: "A-101", author: "J. Park", status: "Accepted" },
  { type: "Callout", comment: "Check the window head height", page: "A-201", author: "S. Lee", status: "" },
  { type: "Cloud+", comment: "Add grab rail", page: "A-101", author: "J. Park", status: "Completed" },
  { type: "Text box", comment: "Ceiling at 2.7 m, not 2.4 m", page: "A-301", author: "M. Ngata", status: "Rejected" },
  { type: "Count", comment: "Fire extinguishers", page: "A-102", author: "S. Lee", status: "Accepted" },
  { type: "Stamp", comment: "Reviewed", page: "A-101", author: "J. Park", status: "Completed" },
];

const FILTERS: { label: string; status: Status | null }[] = [
  { label: "All", status: null },
  { label: "Accepted", status: "Accepted" },
  { label: "Rejected", status: "Rejected" },
  { label: "Completed", status: "Completed" },
];

export function ReviewDemo() {
  const [filter, setFilter] = useState<Status | null>(null);
  const rows = REVIEW_ROWS.filter((r) => filter === null || r.status === filter);

  return (
    <div className="lp-review">
      <div className="lp-review-bar" role="group" aria-label="Filter by status">
        {FILTERS.map((f) => (
          <button key={f.label} type="button" className="lp-chip" aria-pressed={filter === f.status} onClick={() => setFilter(f.status)}>
            {f.label}
          </button>
        ))}
      </div>
      <table className="lp-review-table" key={filter ?? "all"}>
        <caption className="lp-sr">Markups{filter ? `, ${filter}` : ""}</caption>
        <thead>
          <tr>
            <th scope="col">Type</th>
            <th scope="col">Comment</th>
            <th scope="col">Page</th>
            <th scope="col" className="lp-col-author">
              Author
            </th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.comment}>
              <td>{r.type}</td>
              <td>{r.comment}</td>
              <td>{r.page}</td>
              <td className="lp-col-author">{r.author}</td>
              <td>{r.status ? <span className={`lp-status lp-status-${r.status.toLowerCase()}`}>{r.status}</span> : <span className="lp-status-none">None</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
