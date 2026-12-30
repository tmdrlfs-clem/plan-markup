// The landing page's words. Every claim here is something the app does today;
// check the feature before adding a line.

export const STEPS: { title: string; body: string }[] = [
  { title: "Open", body: "Drag a PDF in, or start a blank A1, A3 or A4 sheet. The file stays on your computer." },
  { title: "Set the scale", body: "Click two points a known distance apart, or type the scale printed on the sheet." },
  { title: "Mark up and measure", body: "Clouds, counts, areas and comments, with the totals kept as you go." },
  { title: "Save", body: "Markups save into the PDF. Flatten them and print when the set goes out." },
];

export type Role = { id: string; who: string; title: string; lede: string; points: string[] };

export const ROLES: Role[] = [
  {
    id: "estimators",
    who: "For estimators",
    title: "Takeoffs without the highlighter",
    lede: "Count, measure and total on the drawing itself, then take the list to your spreadsheet.",
    points: [
      "Hold inside a room and the fill spreads to its walls. Let go and you have the area.",
      "A line across a doorway closes the room, so the fill stops where you mean it to.",
      "Length and polylength along walls, pipe and cable runs; area, perimeter and count.",
      "A legend on the sheet counts each symbol and keeps up as you add more.",
      "Scale set per page, so a set with mixed scales still measures right.",
      "The Markups list goes to CSV, sorted and filtered the way you see it.",
    ],
  },
  {
    id: "project-managers",
    who: "For project managers",
    title: "Reviews everyone can follow",
    lede: "Comments sit on the drawing where the problem is, and every markup keeps who made it, when, and where it stands.",
    points: [
      "Clouds, callouts and Cloud+ for a comment with a leader to the spot.",
      "A status on every markup: Accepted, Rejected, Completed or Cancelled.",
      "Sort the Markups list by any column; filter it by type, page, colour or layer, or by any word.",
      "Layers to show or hide each trade's markups.",
      "Stamps, and your own signature, placed and sized on the sheet.",
    ],
  },
  {
    id: "designers",
    who: "For designers",
    title: "Change the drawing, not only the markups",
    lede: "Fix what is printed on the sheet when there is no time to go back to CAD.",
    points: [
      "Edit text where it is printed; the new text takes a matching font.",
      "White-out goes straight into the page, and Ctrl+Z takes it back out.",
      "Select part of a drawing as lines, copy it, and paste it on another sheet at any size.",
      "Capture an area as a picture for a report or an email.",
      "Insert, delete, extract, split and merge pages.",
      "Ten free fonts, embedded in the PDF so it prints the same everywhere.",
    ],
  },
];

export const TOOL_POINTS: string[] = [
  "Keep your own tool sets, and use the ones your company publishes for everyone.",
  "Import your Bluebeam Revu tool sets (.btx) and keep working with the same symbols.",
  "Put the tools you use on the toolbar, in your order, and hide the rest.",
  "Set a style as the default for its tool, so every new markup starts right.",
];

export const SHORTCUTS: [string, string][] = [
  ["L", "Line"],
  ["A", "Arrow"],
  ["C", "Cloud"],
  ["K", "Cloud+"],
  ["T", "Text box"],
  ["Q", "Callout"],
  ["H", "Highlight"],
  ["P", "Pen"],
  ["Shift+Alt+L", "Length"],
  ["Shift+Alt+A", "Area"],
  ["Shift+Alt+C", "Count"],
  ["J", "Dynamic fill"],
  ["Space", "Pan while held"],
  ["Ctrl+0", "Fit width"],
];

export const FEATURE_GROUPS: { title: string; items: string[] }[] = [
  {
    title: "View and find",
    items: [
      "Tabs for several drawings, thumbnails, fit page and fit width.",
      "Search the text of the whole set.",
      "Snap to the drawing's lines and to other markups.",
      "Zoom with the wheel, a trackpad or two fingers.",
    ],
  },
  {
    title: "Measure",
    items: [
      "Length, polylength, area, perimeter, count, angle, radius and diameter.",
      "Dynamic fill for rooms, and dimensions you can place.",
      "Totals for every measurement, and the list exported to CSV.",
    ],
  },
  {
    title: "Mark up",
    items: [
      "Clouds, callouts, text boxes, arrows, lines, shapes, highlighter and pen.",
      "Hyperlinks, attachments and pictures on the sheet.",
      "Line styles, line ends, fill, opacity and fonts in the Properties panel.",
    ],
  },
  {
    title: "Edit the PDF",
    items: [
      "Edit text, white out, copy and paste parts of a drawing.",
      "Insert, delete, extract, split and merge pages.",
      "Flatten markups into the page, or take them back out again.",
    ],
  },
  {
    title: "Save and print",
    items: [
      "Save into the same PDF, or save as a new one.",
      "Markups are standard PDF annotations, so any PDF reader shows them.",
      "Print with or without markups.",
    ],
  },
  {
    title: "Your company",
    items: [
      "Company accounts: invite your team, and choose who manages it.",
      "Tool sets published for the whole company.",
      "Room uses mapped to hazard classes, once for the company.",
    ],
  },
];

export const TRUST: { title: string; body: string }[] = [
  {
    title: "The PDF stays on your computer",
    body: "Drawings open in the browser and are not uploaded. Plan Markup keeps the markups, not the drawings.",
  },
  {
    title: "Nothing lost on a bad connection",
    body: "Every change is kept on your computer first and sent when the connection allows, in order.",
  },
  {
    title: "Your markups follow the file",
    body: "Open the same PDF again, on this computer or another, and your markups are there.",
  },
];

export const SPRINKLER_POINTS: string[] = [
  "Hazard classes ELH and OH with their spacing and coverage figures, or your own.",
  "Pipes that add heads along them at your spacing, or connect the heads already there.",
  "Rooms of any shape, outlined by clicking their corners.",
  "Distances between heads and to the walls, sized to read on an A3 print.",
  "Checks for area per head, spacing, distance to walls and coverage, updated as you move heads.",
  "The report names the rule version a room was checked against.",
  "Your company maps room uses to hazard classes once, for everyone.",
];

export const FAQ: { q: string; a: string }[] = [
  {
    q: "Do I need to install anything?",
    a: "No. Plan Markup runs in the browser. In Chrome or Edge, Save writes back into the same file; in other browsers the saved PDF goes to your downloads.",
  },
  {
    q: "Where are my drawings stored?",
    a: "On your computer. The PDF is opened in the browser and not uploaded. Your markups, scale and settings are saved to your account.",
  },
  {
    q: "Can people without Plan Markup see my markups?",
    a: "Yes. Markups are saved into the PDF as standard annotations, so any PDF reader shows them. Flatten them if they should not be edited.",
  },
  {
    q: "Can I use my Bluebeam tool sets?",
    a: "Yes. Import a .btx file into the Tool Chest. Markups that convert come in as Plan Markup tools; the rest come in as pictures at their paper size.",
  },
  {
    q: "How do I get an account?",
    a: "Your company admin invites you by email. Sign-up for new companies is not open yet.",
  },
  {
    q: "Is the sprinkler layout certified?",
    a: "No. The layout and its checks are advisory. The designer remains responsible for compliance with NZS 4541.",
  },
];
