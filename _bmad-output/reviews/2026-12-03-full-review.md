# Full review 2026-12-03 (tools and properties; security excluded)

Method: each markup type × each style property, through 5 stages:
schema → Properties panel → screen paint → PDF save → reopen.

## Findings

| # | Sev | Area | Finding | Where |
|---|-----|------|---------|-------|
| F1 | High | Properties | `dash` (line style) is in the schema, exported, painted, but no UI sets it on any markup; only Revu imports and head lines have one. Bluebeam's core "Line style" property is missing. | core/markup/properties.ts fieldsOf/withChange |
| F2 | High | Properties | `withChange` never applies `dash` or `cloud` (labels "Change dash" / "Cloud border" exist, dead); `sameStyle` ignores both; the format painter (`withFormat`) drops both, so Copy format from a dashed line or a cloud text box loses them. | core/markup/properties.ts |
| F3 | High | Screen paint | Opacity is ignored on screen for length, polylength, area, count, angle, radius, diameter (and their captions), dimension, note — yet the panel offers Opacity for them and the PDF applies it: screen ≠ PDF. | features/editor/measure-tool.ts paintList measurement branch, paintDimension, drawNote |
| F4 | Med | PDF save | Freehand Highlight is exported as a plain pen: no Multiply blend, so in the PDF it veils the text instead of tinting it as on screen. | core/export/from-app.ts case "highlight" |
| F5 | Med | Properties | Area has no Fill (not in FILLED); the export would fill an area at 35 % only when `fill` is set, which the UI never allows. Bluebeam areas are normally filled. | core/markup/properties.ts FILLED |
| F6 | Med | Tools | Every new markup from a built-in tool starts in one fixed style (red, 1 pt, 10 pt; measure style for measurements). No per-tool memory of the last used properties (Revu remembers per tool; "set as default"). Only Tool Chest tools carry a style. | features/editor/measure-tool.ts markupOf |
| F7 | **Critical** | PDF save | Text in a text box / callout / Cloud+ / typewriter / revision / legend is always written horizontal in the page's user space with an identity text matrix. On a page with /Rotate (2 of the 10 sample drawings are /Rotate 270) the saved text runs sideways and is clipped to the box (verified: rendered "HELLO TEXT B" vertical in a horizontal box). A text box the user rotated is saved unrotated. | core/export/appearance.ts textBlock; from-app.ts rect: box(points) |
| F8 | High | PDF save | Same root cause as F7 for images: an image stamp is written into its bounding box with no rotation (`rect` + axis `cm`), so a rotated image, or one placed upright on a /Rotate sheet, is saved turned or stretched. (Select Area clips use corners and are fine.) Typewriter (`at: [x0, y1]`), link, revision, legend likewise lose rotation. | core/export/from-app.ts image/typewriter; appearance.ts imageStamp |
| F9 | High | Markups list | Author column shows the signed-in user on every row (`ctx.author`), so a teammate's markups read as mine; the DB keeps `author_id`/`updated_by` but they are not loaded. The saved PDF also writes the saver as every markup's author. | features/editor/markups-list-panel.tsx; core/export/from-app.ts author |
| F10 | Low | Markups list | Comments and Status columns are always empty placeholders (no replies/status feature). Either hide them or build status (Revu: None/Accepted/Rejected/Completed). | markups-list-panel.tsx |
| F11 | **Critical** | PDF save | Text boxes and callouts wrap on screen but the PDF layout never wraps (`layoutText` only splits on newlines) and the box clips: a long sentence is cut at the box edge in the saved PDF (verified: "Relocate this sprinkler head 300 mm" kept, "north to clear the new duct run" lost). | core/export/appearance.ts layoutText/textBlock |
| F12 | High | PDF save | Measurement captions are always 7 pt in the PDF (`LABEL_SIZE`), ignoring the Caption size property, and a caption the user moved (`captionOffset`, Story 4.6) is written at its default place. | core/export/appearance.ts; from-app.ts |
| F13 | Low | Properties | Carlito (Revu Calibri imports) is written as Helvetica in the PDF: wider glyphs, more clipping risk with F11. | from-app.ts text style |
| F14 | Low | Editing | No way to delete a single vertex of a polygon / area / zone / polyline (Revu: right-click vertex → Delete). Context menu has no Properties / Set as default. | markup-context-menu.tsx |
| F15 | Med | PDF save | An area's holes (cutouts) are dropped in the PDF: the polygon is written whole while its caption gives the net area. | core/export/from-app.ts case "area" |
| F16 | Med (plausible) | 4541 / paste | Copying a zone with its heads: the zone gets a new id but the pasted heads keep `head.zoneId` of the original zone, so they count for (and are checked against) the original. | core/markup/transform.ts copiesOf |
| R1 | Risk | Save/open | A PDF saved by the app, then edited in Revu and reopened: the save record's base hash no longer matches, so it opens "as is" with the app's annotations baked into the base; a later Save writes the app's markups again on top (possible duplicates). Needs a manual test. | features/export/file-save.ts openSavedPdf |

## Not yet reviewed
Tool Chest / .btx import, snapping, calibration dialog, undo + sync edge cases, workspace chrome, 4541 engine (reviewed in 9.13).

## Outcomes (2026-12-04, branch review-fixes)

| # | Outcome |
|---|---------|
| F1 | Fixed: Properties → Line style (Solid / Dashed / Dotted / Dash dot) on every stroked markup except hand strokes, covers, pictures, text marks; dashes drawn in multiples of the width and rescaled when the width changes; an imported Revu pattern shows as "Custom (imported)". |
| F2 | Fixed: `withChange` applies dash and cloud; `sameStyle` compares them; the format painter copies them. |
| F3 | Fixed: measurements (all kinds, with captions), dimensions and notes paint at their opacity on screen, as the PDF writes them. |
| F4 | Fixed: a freehand highlight is written with the Multiply blend at its opacity. |
| F5 | Fixed: Area has Fill (screen fills its rings even-odd at 35 % × opacity; the PDF the same). |
| F6 | Fixed: Properties → Set as default saves a markup's style as its type's default (this browser); every creation path (draw tools, ink, fill, text marks, insert text, text tools with the format bar) and the drawing preview start from it. |
| F7 | Fixed: text boxes, callouts, Cloud+, typewriters, revision stamps and legends are written in their own corners' frame, so text reads as on screen on /Rotate pages and in turned boxes. Verified by rendering a /Rotate 270 page with PyMuPDF. |
| F8 | Fixed: image stamps are drawn onto their four corners. |
| F9 | No change: markup sets are per user (RLS), so every row's author is the signed-in user. Revisit when sets are shared. |
| F10 | Fixed: Comments placeholder removed; Status is real (None / Accepted / Rejected / Completed / Cancelled) in Properties, the Markups list (sort, filter, quick filter) and the CSV summary. Not written to the PDF yet. |
| F11 | Fixed: the PDF wraps words exactly as the screen does (shared `wrapText`, PDF face widths); when the PDF face runs longer, the text is set up to 30 % smaller rather than clipped. |
| F12 | Fixed: captions use the Caption size, the user's moved position, the longest polylength segment (as on screen), and read upright on /Rotate pages; counts are circles with their number, as on screen. |
| F13 | Mitigated by F11's fit: Carlito is still written as Helvetica. |
| F14 | Fixed: right-click a vertex → Delete vertex (polygon, area, zone, cloud, Cloud+ cloud, polyline, polylength; never below 3 / 2 points; an area or zone that would cross itself is refused). |
| F15 | Fixed: area holes are left open in the PDF (even-odd). |
| F16 | Confirmed and fixed: heads pasted with their zone join the pasted zone. |
| R1 | Checked: no duplicates (a file changed elsewhere gets a new hash, so no markups are re-applied); it now tells the user the file was changed in another app and opens as it is. |
