"use client";

import { useState } from "react";

// Page editing, as a toy: insert a sketch page after A-101 and the pages after
// it make room (transform only, so they glide); delete it and they close up.

const BASE = ["A-100", "A-101", "A-102", "A-103"];
const NEW_PAGE = "SK-01";

function Thumb({ name, fresh }: { name: string; fresh: boolean }) {
  return (
    <svg viewBox="0 0 84 60" aria-hidden="true" className={fresh ? "lp-thumb-art lp-thumb-fresh" : "lp-thumb-art"}>
      <rect className="lp-thumb-sheet" x={1} y={1} width={82} height={58} />
      <rect className="lp-thumb-tb" x={66} y={4} width={14} height={52} />
      {fresh ? (
        <path className="lp-thumb-sketch" d="M10 44C18 30 26 38 34 24S50 18 58 30" />
      ) : (
        <path className="lp-thumb-plan" d={name === "A-100" ? "M10 12H58V48H10Z M10 30H34" : "M10 12H58V48H10Z M34 12V30 M10 30H58"} />
      )}
    </svg>
  );
}

export function PagesDemo() {
  const [inserted, setInserted] = useState(false);
  const pages = inserted ? [BASE[0], BASE[1], NEW_PAGE, ...BASE.slice(2)] : BASE;

  return (
    <div className="lp-pages">
      <ol className="lp-pages-strip" aria-label="Pages">
        {[...BASE, NEW_PAGE].map((name) => {
          const at = pages.indexOf(name);
          const shown = at !== -1;
          const slot = shown ? at : 2;
          return (
            <li
              key={name}
              className={shown ? "lp-page" : "lp-page lp-page-out"}
              aria-hidden={!shown}
              style={{ transform: `translateX(calc(${slot} * (100% + var(--lp-page-gap))))` }}
            >
              <Thumb name={name} fresh={name === NEW_PAGE} />
              <span>{name}</span>
            </li>
          );
        })}
      </ol>
      <div className="lp-pages-actions">
        <button type="button" className="lp-btn lp-btn-quiet" onClick={() => setInserted((v) => !v)}>
          {inserted ? "Delete SK-01" : "Insert a page after A-101"}
        </button>
        <p className="lp-demo-says" aria-live="polite">
          {inserted ? "SK-01 is page 3 of 5." : "Four pages in the set."}
        </p>
      </div>
    </div>
  );
}
