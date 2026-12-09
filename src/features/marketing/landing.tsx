import Link from "next/link";
import { ADVISORY_NOTICE } from "@/core/sprinkler/report";
import { SheetDemo } from "./sheet-demo";
import "./landing.css";

// The landing page (/): a PDF editor for drawing sets, shown on one drawing.
// The hero is the sheet itself (sheet-demo.tsx); the rest is plain lists. The
// fuller marketing site (pricing, FAQ, help) is Epic 13.

export const FEATURE_GROUPS: { title: string; items: string[] }[] = [
  {
    title: "Measure",
    items: [
      "Set the scale from two points or from the scale printed on the sheet.",
      "Length, polylength, area, perimeter, count, angle, radius and diameter.",
      "Totals for every measurement, and the list exported to CSV.",
    ],
  },
  {
    title: "Mark up",
    items: [
      "Clouds, callouts, text, arrows, shapes, highlighter and pen.",
      "Stamps, and your own signature.",
      "A status, label and comment on every markup, in a list you can sort and filter.",
      "Save a styled markup as a tool and share it across your company.",
    ],
  },
  {
    title: "Edit the PDF",
    items: [
      "Change the text on a sheet, in a matching font.",
      "White out what should go.",
      "Copy part of a drawing and paste it on another sheet.",
      "Insert, delete, extract, split and merge pages.",
    ],
  },
  {
    title: "Save and share",
    items: [
      "Markups save into the PDF, so any PDF reader shows them. Flatten them when the set goes out.",
      "Runs in the browser, with nothing to install. Zoom with a trackpad or two fingers.",
      "Company accounts with roles, invitations and an activity log.",
    ],
  },
];

// The sprinkler example: an L-shaped zone with a hole, in its own units. The
// heads sit in the middle of ceiling tiles (the grid lines run 10 + 20k across, 5 + 20k down).
const ZONE = "40,40 360,40 360,260 200,260 200,170 40,170";
const ZONE_PATH = "M40 40H360V260H200V170H40Z M250 90V120H290V90Z";
const HEADS: [number, number][] = [
  [80, 75],
  [160, 75],
  [240, 75],
  [320, 75],
  [80, 135],
  [160, 135],
  [240, 135],
  [320, 135],
  [240, 215],
  [320, 215],
];

function SprinklerDrawing() {
  return (
    <svg className="lp-zone-art" viewBox="0 0 400 300" role="img" aria-label="An L-shaped zone with ten sprinkler heads placed on a grid and their coverage shown">
      <defs>
        <clipPath id="lp-zone-clip">
          <path d={ZONE_PATH} clipRule="evenodd" />
        </clipPath>
      </defs>
      <g clipPath="url(#lp-zone-clip)">
        <rect className="lp-zone-fill" x={0} y={0} width={400} height={300} />
        <g className="lp-ceiling">
          {Array.from({ length: 20 }, (_, i) => (
            <line key={`v${i}`} x1={10 + i * 20} y1={0} x2={10 + i * 20} y2={300} />
          ))}
          {Array.from({ length: 15 }, (_, i) => (
            <line key={`h${i}`} x1={0} y1={5 + i * 20} x2={400} y2={5 + i * 20} />
          ))}
        </g>
      </g>
      <g className="lp-zone-spacing">
        <line x1={80} y1={75} x2={160} y2={75} />
        <line x1={80} y1={75} x2={80} y2={135} />
      </g>
      <polygon className="lp-zone" points={ZONE} />
      <rect className="lp-zone-hole" x={250} y={90} width={40} height={30} />
      {HEADS.map(([x, y]) => (
        <g key={`${x},${y}`} className="lp-head">
          <circle cx={x} cy={y} r={7} />
          <line x1={x - 4} y1={y} x2={x + 4} y2={y} />
          <line x1={x} y1={y - 4} x2={x} y2={y + 4} />
        </g>
      ))}
      <line className="lp-zone-dim" x1={80} y1={22} x2={160} y2={22} />
      <text className="lp-zone-dimtext" x={120} y={16} textAnchor="middle">
        4.0 m
      </text>
    </svg>
  );
}

export function Landing() {
  return (
    <div className="lp">
      <a className="lp-skip" href="#content">
        Skip to content
      </a>
      <div className="lp-wrap">
        <header className="lp-nav">
          <Link className="lp-logo" href="/" aria-label="Plan Markup home">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 21V3h12l6 6v12Z" />
              <path className="lp-logo-cloud" d="M9 15a2.2 2.2 0 0 1 4 0a2.2 2.2 0 0 1 4 0" />
            </svg>
            Plan Markup
          </Link>
          <nav aria-label="Sections" className="lp-links">
            <a href="#features">Features</a>
            <a href="#sprinklers">Sprinklers</a>
            <Link className="lp-btn lp-btn-quiet" href="/sign-in">
              Sign in
            </Link>
          </nav>
        </header>

        <main id="content">
          <section className="lp-hero" aria-labelledby="lp-title">
            <h1 id="lp-title">Measure, mark up and edit construction drawings in your browser.</h1>
            <div className="lp-hero-side">
              <p className="lp-lede">
                Open a PDF drawing set, set the scale, and do the takeoff, the review and the changes in one place. Your markups save into the PDF.
              </p>
              <div className="lp-cta">
                <Link className="lp-btn lp-btn-primary" href="/sign-in">
                  Sign in
                </Link>
                <span className="lp-cta-note">New here? Your company admin sends the invitation.</span>
              </div>
            </div>
          </section>

          <SheetDemo />

          <section id="features" className="lp-features" aria-labelledby="lp-features-title">
            <h2 id="lp-features-title">Everything you do to a drawing set</h2>
            <div className="lp-groups">
              {FEATURE_GROUPS.map((g) => (
                <div key={g.title} className="lp-group">
                  <h3>{g.title}</h3>
                  <ul>
                    {g.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>

          <section id="sprinklers" className="lp-sprinklers" aria-labelledby="lp-sprinklers-title">
            <div className="lp-sprinklers-text">
              <h2 id="lp-sprinklers-title">Sprinkler layouts to NZS 4541</h2>
              <p>
                For fire sprinkler designers in New Zealand. Outline a zone and choose its use: Plan Markup places the heads to the spacing and
                coverage rules, lines them up with the ceiling grid, and reports every check. Move a head and the checks follow.
              </p>
              <p className="lp-advisory">{ADVISORY_NOTICE}</p>
            </div>
            <SprinklerDrawing />
          </section>
        </main>

        <footer className="lp-footer">
          <p>© 2026 Plan Markup, New Zealand</p>
          <p className="lp-footer-fine">Bluebeam and Revu are trademarks of Bluebeam, Inc. Plan Markup is not affiliated with or endorsed by Bluebeam, Inc.</p>
          <Link href="/sign-in">Sign in</Link>
        </footer>
      </div>
    </div>
  );
}
