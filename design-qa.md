# SCADA Flow design QA

Source: `docs/design/scada-flow/screenshots/01-Main.png` through `07-Mobile.png`, restored from approved branch `claude/bold-euler-vijc7a` (a19da90). The original HTML models in `docs/design/scada-flow/project/` are the implementation source. The private Claude artifact could not be opened; no design decisions depend on an inferred rendering of it.

Implementation: `http://localhost:3019/flow` and its child routes, rendered in the Codex in-app Chromium browser. Six desktop comparisons use 1440px CSS width, heights 1620/960/1540/1280/1240/1240, matching the original PNG pixels at 1x density. Mobile screens use 390x844 at 1x; they are combined with the same 40px board padding/gaps as the 1330x924 original. Desktop screenshots were captured after fonts loaded and Builder fit reached 100%.

## Findings and iterations

1. **P2, corrected: inherited layout/typography changed density.** EDI Tailwind line-height and border-box sizing moved the template filters onto a new row and narrowed Cloud panels. Scope resets restore the source font/line-height/content-box behavior while retaining native control sizing. Post-fix `templates-comparison.png`, `cloud-comparison.png`, and all other desktop comparisons show the source composition restored. Templates has two columns, and Dev/Staging/Production remain on one row.
2. **P2, corrected: Builder could crop right nodes.** The 904x620 source graph is scaled to the available stage with ResizeObserver and an explicit Fit action. All nine nodes and their connections are visible at desktop 100%, and smaller widths fit the entire graph. Movement updates connection geometry and clamps nodes within the graph bounds.
3. **P2, corrected: narrow property panel overflow.** Content-box children with width 100% plus margins/padding exceeded the viewport. The responsive property panel now sizes those containers with border-box/auto width. Post-fix browser width checks cover 390px and 768px.
4. **P2, corrected: inline audit copy lost spaces.** The importer now preserves literal spaces between inline elements. Post-fix Cloud audit text no longer joins user names and action words.
5. **P2, corrected: demo navigation overlapped mobile tabs.** On the three dedicated mobile routes, the compact demo control is moved into the top safe area. It no longer covers Runtime/Alerts/Flows/Control navigation.
6. **P3, accepted:** Windows Chromium antialiasing produces slightly heavier small type than the supplied screenshots. Font families and numeric weights remain those in the original HTML; altering the weights to imitate another rasterizer would change the approved typography.

## Required fidelity surfaces

- **Fonts/typography:** Geist, Geist Mono and Instrument Serif loaded; headline hierarchy, italic display face, monospace metadata, wrapping and source sizes retained. The line-height inheritance correction is verified in Builder library and template card details.
- **Spacing/layout:** full-view comparisons cover all desktop pages; focused 770x480 regions compare graph nodes, chart/table density, templates and the organization/environment tree. No desktop major-region or above-the-fold mismatch remains. Mobile screens match the original content frame. Smaller desktop widths stack panels; Builder scales the graph and allows debug-only horizontal scrolling.
- **Colors/tokens:** source graphite #060708, text #ECEFE9, muted #A3ABA2, lime #C6F432, warning #F5B841 and error colors are preserved, including original glass gradients, borders, shadows and SVG glow definitions.
- **Assets/image quality:** original SVG paths and marks are preserved as React SVG, with valid attribute names. No invented substitute imagery is used. The showcase PNG is the unchanged approved mobile source; the three actual mobile pages render live controls.
- **Copy/content:** source product text and sample metrics are retained. Added demo controls/dialogs clearly describe browser-only simulation. Publish, replay, approval and industrial actions do not claim to have changed production systems.

## Functional/accessibility checks

- Dragging and Shift+Arrow keyboard movement preserve connections; editable properties keep their values in browser storage.
- `valid:false` test input follows the reject path and creates debug output; malformed JSON and invalid graphs produce useful errors.
- Template category filters, selection and import produce a separate editable graph.
- Mobile alert acknowledgment reduces the open count; pause/resume changes the sample flow state and live count.
- Runtime range and connector filters update the sample view. Empty template/alert results have a visible message.
- Native buttons/links/inputs, labelled controls, focus outlines and reduced-motion styles are present. The source's intentionally compact desktop library is retained; mobile operator controls keep the original larger targets.
- No new console warnings/errors were observed in the fresh production preview. Early development SVG attribute warnings were corrected before final captures.

## Evidence

Local browser evidence is under ignored `docs/design/scada-flow/verification/`: `overview-comparison.png`, `builder-comparison.png`, `integrations-comparison.png`, `templates-comparison.png`, `runtime-comparison.png`, `cloud-comparison.png`, `mobile-comparison.png`, focused `*-detail.png`, narrow screenshots, and final public deployment captures. Each comparison places the approved source on the left and implementation on the right.

## Limits

This verifies visual implementation and local demo behavior. Real connectors, deployment execution, tenant authorization, runtime monitoring and audit retention require backend integration. Full screen-reader, cross-browser and real-device certification remain future production work. Source animations are compared at different phases; moving packet positions are expected to differ.

## Implementation checklist

- [x] Preserve approved desktop/mobile source design and original assets.
- [x] Correct inherited typography, grid width, graph fit and inline spacing.
- [x] Validate graph editing and local simulation with targeted tests.
- [x] Re-capture final mobile safe-area control and tablet panel fixes.
- [x] Verify deployed public pages and existing EDI health/authentication.

## Deployment verification

2026-10-19: image `scada-edi:20261019-flow-final`, container running/healthy, active release `/opt/scada-edi/releases/20261019-flow-final`. All ten Flow page routes, showcase asset and login return HTTP 200 over HTTPS. EDI health is ready; SCADA ID and database providers remain enabled. `/api/edi/dashboard` returns 401 without credentials; EMS `/login` on port 3016 remains 200. The guarded deploy verified that the runtime environment file hash was unchanged. Public Builder test with `valid:false` produced reject-branch debug entries and a clear local-demo completion notice; public browser console has no warnings/errors. Evidence: `deployed-overview.png`, `deployed-builder.png`.

final result: passed
