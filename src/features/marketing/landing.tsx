import Link from "next/link";
import type { ReactNode } from "react";
import { ADVISORY_NOTICE } from "@/core/sprinkler/report";
import { FillDemo } from "./fill-demo";
import { FAQ, FEATURE_GROUPS, ROLES, type Role, SHORTCUTS, SPRINKLER_POINTS, STEPS, TOOL_POINTS, TRUST } from "./landing-content";
import { PagesDemo } from "./pages-demo";
import { ReviewDemo } from "./review-demo";
import { SheetDemo } from "./sheet-demo";
import { ToolChestArt } from "./tool-chest-art";
import "./landing.css";

// The landing page (/): a PDF editor for drawing sets. The hero is one drawing
// sheet (sheet-demo.tsx); each job then gets its own section with a small demo
// to try; the rest is plain lists. Words live in landing-content.ts. The
// fuller marketing site (pricing, help) is Epic 13.

// Small drawings for the four steps, in the sheet's own markup colours.
const STEP_ART = [
  <svg key="open" viewBox="0 0 40 40" aria-hidden="true">
    <path className="lp-glyph" d="M10 5H24L31 12V35H10Z" />
    <path className="lp-glyph" d="M24 5V12H31" />
    <path className="lp-glyph-edit" d="M15 22H26M15 27H22" />
  </svg>,
  <svg key="scale" viewBox="0 0 40 40" aria-hidden="true">
    <path className="lp-glyph" d="M5 24H35M5 19V29M35 19V29M15 21V27M25 21V27" />
    <circle className="lp-glyph-takeoff" cx={5} cy={24} r={2.5} />
    <circle className="lp-glyph-takeoff" cx={35} cy={24} r={2.5} />
  </svg>,
  <svg key="markup" viewBox="0 0 40 40" aria-hidden="true">
    <path className="lp-glyph-review" d="M9 28a5 5 0 0 1 0-10a6 6 0 0 1 10-6a6 6 0 0 1 11 1a5 5 0 0 1 2 15Z" />
  </svg>,
  <svg key="save" viewBox="0 0 40 40" aria-hidden="true">
    <path className="lp-glyph" d="M8 8H28L33 13V33H8Z" />
    <path className="lp-glyph" d="M13 8V16H26V8M13 33V24H28V33" />
  </svg>,
];

const ROLE_DEMO: Record<string, ReactNode> = {
  estimators: <FillDemo />,
  "project-managers": <ReviewDemo />,
  designers: <PagesDemo />,
};

function RoleSection({ role, flip }: { role: Role; flip: boolean }) {
  return (
    <section id={role.id} className={flip ? "lp-role lp-role-flip" : "lp-role"} aria-labelledby={`lp-${role.id}-title`}>
      <div className="lp-role-text">
        <p className="lp-who">{role.who}</p>
        <h2 id={`lp-${role.id}-title`}>{role.title}</h2>
        <p className="lp-role-lede">{role.lede}</p>
        <ul className="lp-points">
          {role.points.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      </div>
      <div className="lp-role-demo">{ROLE_DEMO[role.id]}</div>
    </section>
  );
}

function Keys({ keys }: { keys: string }) {
  const parts = keys.split("+");
  return (
    <span className="lp-keys">
      {parts.map((k, i) => (
        <span key={k}>
          {i > 0 ? <span className="lp-plus">+</span> : null}
          <kbd>{k}</kbd>
        </span>
      ))}
    </span>
  );
}

// The sprinkler example: an L-shaped room with a hole, in its own units (80 to 4 m). The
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
    <svg className="lp-zone-art" viewBox="0 0 400 300" role="img" aria-label="An L-shaped room with ten sprinkler heads placed in rows, the circle each one covers and the 4.0 m between two of them">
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
        {/* As the app draws it: half the maximum spacing round each head. */}
        {HEADS.map(([x, y]) => (
          <circle key={`${x},${y}`} className="lp-head-cover" cx={x} cy={y} r={40} />
        ))}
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
            <a href="#how">How it works</a>
            <a href="#features">Features</a>
            <a href="#sprinklers">Sprinklers</a>
            <a href="#faq">Questions</a>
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

          <section id="how" className="lp-how" aria-labelledby="lp-how-title">
            <h2 id="lp-how-title">From a PDF to an issued set</h2>
            <ol className="lp-steps">
              {STEPS.map((s, i) => (
                <li key={s.title}>
                  <div className="lp-step-top">
                    {STEP_ART[i]}
                    <span className="lp-step-n" aria-hidden="true">
                      {i + 1}
                    </span>
                  </div>
                  <h3>{s.title}</h3>
                  <p>{s.body}</p>
                </li>
              ))}
            </ol>
          </section>

          {ROLES.map((role, i) => (
            <RoleSection key={role.id} role={role} flip={i % 2 === 1} />
          ))}

          <section id="tools" className="lp-role" aria-labelledby="lp-tools-title">
            <div className="lp-role-text">
              <p className="lp-who">For the whole company</p>
              <h2 id="lp-tools-title">Your symbols, the same on every drawing</h2>
              <p className="lp-role-lede">Save a styled markup as a tool once, and everyone places it the same way.</p>
              <ul className="lp-points">
                {TOOL_POINTS.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
            <div className="lp-role-demo">
              <ToolChestArt />
            </div>
          </section>

          <section className="lp-keyboard" aria-labelledby="lp-keys-title">
            <div>
              <h2 id="lp-keys-title">Keys you already know</h2>
              <p className="lp-role-lede">One key for each tool: press it and start drawing. The full list is in the app under Help.</p>
            </div>
            <dl className="lp-shortcuts">
              {SHORTCUTS.map(([keys, what]) => (
                <div key={keys}>
                  <dt>
                    <Keys keys={keys} />
                  </dt>
                  <dd>{what}</dd>
                </div>
              ))}
            </dl>
          </section>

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

          <section className="lp-trust" aria-labelledby="lp-trust-title">
            <h2 id="lp-trust-title">Your drawings stay with you</h2>
            <div className="lp-trust-cols">
              {TRUST.map((t) => (
                <div key={t.title}>
                  <h3>{t.title}</h3>
                  <p>{t.body}</p>
                </div>
              ))}
            </div>
          </section>

          <section id="sprinklers" className="lp-sprinklers" aria-labelledby="lp-sprinklers-title">
            <div className="lp-sprinklers-text">
              <p className="lp-who">For fire sprinkler designers in New Zealand</p>
              <h2 id="lp-sprinklers-title">Sprinkler layouts to NZS 4541</h2>
              <p>
                You place the heads and draw the pipes; Plan Markup shows what each head covers, measures it to the walls and to the next head, and
                checks the room against the rules. Move a head and the checks follow.
              </p>
              <ul className="lp-points">
                {SPRINKLER_POINTS.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
              <p className="lp-advisory">{ADVISORY_NOTICE}</p>
            </div>
            <SprinklerDrawing />
          </section>

          <section id="faq" className="lp-faq" aria-labelledby="lp-faq-title">
            <h2 id="lp-faq-title">Questions</h2>
            <div className="lp-faq-list">
              {FAQ.map((f) => (
                <details key={f.q}>
                  <summary>{f.q}</summary>
                  <p>{f.a}</p>
                </details>
              ))}
            </div>
          </section>

          <section className="lp-close" aria-labelledby="lp-close-title">
            <h2 id="lp-close-title">Open your next drawing set here</h2>
            <Link className="lp-btn lp-btn-primary" href="/sign-in">
              Sign in
            </Link>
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
