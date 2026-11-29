# Status

## Milestone 1 – Foundation (DONE, QA-approved 2026-11-29)
- [x] Scaffold (Vite/React/TS strict, Tailwind v4, Vitest, Playwright)
- [x] Domain schema, project factory, command store with undo/redo
- [x] Persistence: IndexedDB, versions, JSON IO, migrations
- [x] Geometry kernel + tests
- [x] App shell, design system, i18n (UI agent): menubar, toolbar, project/library/layers panels, property grid, issues/history/command-line tabs, status bar, resizable panels, project dialogs + autosave (2 s). Browser-checked at ~1000x600 only (pane limit).
  - Command line extension hook: `registerCommandHandler` in src/ui/commandLine.ts. Layer commands: src/ui/layerCommands.ts. 3D pane is a labelled note until milestone 4.
- [x] Integration, browser check, QA review (2 rounds; 13 findings fixed and re-tested)
- [x] Engineering (`src/engineering`): fuel LHV_ar (decision #8), storage autonomy, monthly energy balance, economics (NPV/LCOH/payback/sensitivity). All return `Calc<T>` (ok/errors) with `trace` + `limitations` i18n keys; `eng.*` keys in sv/en.
- Engineering assumptions: monthly (not hourly) model; months with avg load < min output = on/off cycling at min output; distribution loss raises required boiler output (demand/(1-loss)); economics in real terms, payback ignores residual value; extraction flags never change volume (only deadVolumeM3).
- Demo monthly profile in energy.ts is fictional (HDD-like), flagged via `usingDemoProfile`.
- Geometry (`src/geometry`, 60 tests): vec, polygon (shoelace, PIP, self-intersection, miter offset), segment (intersect/trim/extend), transform (T·R·Mirror, ports/zones/footprint), walls/openings, snapping, collision (SAT + concave overlap + prisms), calibration, units.
- Geometry conventions: touching = not overlapping (shared boundary only); snap priority endpoint/port > intersection > midpoint > center > perpendicular > nearest > grid, then ortho/angle constraint (length grid-rounded).
- Geometry limits: offsetPolygon has no miter limit and no self-intersection repair; no holes; coordinate input uses ';' separator (',' only when unambiguous).
- 2D viewport (CAD agent, `src/render2d`): SVG plan with adaptive grid, all element types, selection (click/window/crossing box), drag-move with snapping (one `moveElements` per drag), arrow nudge, context menu, fit-to-extents (`fitToExtents`, `zoom fit`/`zooma`). Pure logic + tests: viewTransform, hitTest/shapes. Drawing tools not built (milestone 2); labels are fixed pixel size so they overlap when zoomed far out.
- Door swing convention: `left-*` hinges at wall-start side, `*-in` swings to the wall's left-hand side. Rooms/reference images are backdrops: drag from them starts a box select, click selects.

## QA fixes round 1 (Implementation & Integration)
- Context menu fixed (stops pointerdown/contextmenu propagation to the viewport host). Draw tools are gated by `implemented` in `src/ui/tools.ts` (all false until milestone 2; flip flags to enable). Use `requestTool`/`isToolImplemented` instead of `setTool` for user-initiated tool changes.
- `isElementVisible`/`inActiveAlternative` live in `src/commands/visibility.ts` (used by select-all, explorer, viewport). Command labels: `labelKey`/`labelVars` on `Command` + `HistoryEntry` (small addition in src/store/projectStore.ts), translated in the History tab via `cmd.*` keys (`src/i18n/locales/commands.ts`). Built-in layer names translate via `layer.<id>` keys (`src/ui/layerNames.ts`).
- E2E: e2e/m1-qa-fixes.spec.ts; unit: src/commands/visibility.test.ts.

## Milestone 2 – Precision 2D CAD (DONE, QA-approved 2026-11-29, 2 rounds)
- Modify (CAD agent B): `src/commands/modify.ts` (rotate/copy/mirror/offset/trim/extend/align/distribute/resize/group; `expandGroups(project, ids)` for click-selects-group, `selectionBounds`), tools in `src/render2d/tools/modify/` (move/copy/rotate/mirror/offset/trim/extend/align; ghost previews = real command run on a throw-away Immer copy), shared menu/context/command-line actions in `src/ui/modifyActions.ts`. Unit tests: commands/modify.test.ts + tools/modify/tools.test.ts.
- Modify limits: components cannot be resized per instance (size comes from the definition); reference images cannot be mirrored; trim/extend only for walls; offset only walls/rooms; openings are copied/mirrored only with their host wall; trimming deletes openings that no longer fit.
- Modify browser-checked (viewport integration present): Rotate 90 (menu), copy/mirror(keep)/rotate via command line + clicks, undo; e2e/m2-modify.spec.ts (3 tests). Not browser-tested: offset/trim/extend/align tools and ghost previews by eye.
- Measure/dimension/calibrate (agent C): tools in src/render2d/tools/measure (registered), import in src/import (PNG/JPEG/WebP/PDF p.1 via pdfjs-dist, 25 MB cap, 200 dpi, 8000 px cap), ReferenceImageProps.tsx. Pure logic unit-tested; not browser-verified until viewport wiring lands. Linear dimension only (angular/radial are measure-only, not stored).
- Drawing + tool host (CAD agent A): viewport hosts the InteractiveTool contract (snapped/ortho ToolPoint, Shift toggles ortho, keys Enter/Esc/Backspace/Tab/Space via window capture, right-click = Enter, command-line input via registerCommandHandler, prompt in `tools/promptStore.ts` shown on canvas + command line, dynamic length/angle readout, isolate honoured). Tools in `src/render2d/tools/draw/` (wall, room, opening, obstacle, component) + `hjälp` command. Library click places components.
- Drag-move now snaps the grabbed geometry's nearest grip (`render2d/moveSnap.ts`), so grid-only moves land on grid multiples (fixes the odd 5949/2852 issue).
- Tests: draw/logic.test.ts, moveSnap.test.ts, e2e/m2-draw.spec.ts. Limits: new building elements are phase 'existing', components 'proposed'; with an anchor a single "2,5" is a length (use ';' for points); obstacle has no toolbar button (command `hinder`).

- M2 QA fixes (round 2): group click-select keeps the whole group (pointerup uses expandGroups); reference-image warning is its own wrapping block; Esc in the command line forwards to the tool (one Esc = one step, then exit to select); obstacle in toolbar (B) and Rita menu, Kalibrera in Verktyg menu; status-bar snap popover (per-type checkboxes + angle step); isolate bar on canvas + status badge; typed dimension offset keeps its sign (positive = left of a→b); `roundMm`/`roundVec` (0.001 mm) in draw builders and modify commands; obstacle defaults to kind 'obstacle' named "Hinder N" (keyword pelare/balk/... changes kind and name); planned tooltips per tool via `plannedMilestone` (route = 3); label halos on dimension/measure text; new snap glyphs. Wall endpoints are not linked (DECISIONS #10, `hjälp`). Tests: e2e/m2-qa-fixes.spec.ts. Browser-checked in the Browser pane at 1600x960: items 2, 5, 6, 11, 12 (endpoint glyph only), 13.

## Known issues
- 3D: perspective camera only (Top view shows perspective), no wall corner joins, doors drawn as translucent panes, dimensions/reference images not in 3D, section settings not saved; issue markers in 2D are not clickable.
- Route obstacle check evaluates one opening at a time (a pipe through two adjacent openings is not merged); issue rows without a location select but do not zoom.
- Route network must be chosen (keyword, port or System menu) before the first free point.
- Wall endpoints are not linked: editing one wall does not move connected walls (no join/corner clean-up).
- Modify coordinates are rounded to 0.001 mm, so distribute gaps are equal only to that precision.
- Component/room labels are hidden when estimated text width (0.6 x font px x chars) exceeds the footprint's screen width; this is an estimate, not measured text, and labels of overlapping elements (e.g. room name under a component) can still collide.
- Locked-element notices for Delete reuse `canvas.locked`/`canvas.lockedSome` (wording generalised to "cannot be changed").
- Visual checks done in the ~800x600 Browser pane only.
- Labels: fit check is estimated; component labels can still overlap neighbours (boiler/conveyor in demo).
- Pan via middle mouse/Space not covered by automated tests.
- Esc in command line cancels the whole in-progress chain (Backspace removes one point).
- PDF import not browser-verified by QA; perpendicular/port/centre snaps covered by unit tests only.

## Milestone 3 – Industrial systems (DONE, QA round 1 fixed 2026-11-29)
- Networks (engineering agent): `src/networks/` ports (listWorldPorts/findWorldPort), compat (canConnect), routes (routeMetrics, checkRoute/checkAllRoutes, ruleIds `route.*`, i18n `net.issue.*`), follow (reattachRoutes, called from move/rotate/mirror/align/distribute/updateElement; storage outputs now move/rotate/mirror with their room).
- Route checks are geometric only (centreline vs wall/obstacle/component prisms; hosted wall openings are honoured, oblique crossings use chord d/sinθ with the centreline inside the slot through the wall thickness); fuel >45 deg and flue downslope are 'unverified'. Locked routes do not follow equipment and report `route.endpoint-detached`. Tests: networks/networks.test.ts.
- Component library editor (UI agent): `src/ui/library/` (LibraryPanel in the Library tab, tabbed ComponentEditor modal, PlanPreview, pure editorModel/typesFile), commands in `src/commands/library.ts` (update/duplicate/delete-guarded/listUsages/setComponentDefinitions), keys `lib.*`. Types file `{format:'plantplanner-component-types',version:1,definitions}` with replace/copy/skip on id collision.
- Editing a type updates all placed instances; delete is refused while used (notice). Built-in demo types get "Kopiera till projekt och redigera"; boiler technical keys are pre-listed empty (source unknown, "saknas"). Tests: commands/library.test.ts, ui/library/*.test.ts, e2e/m3-library.spec.ts. Browser-checked editor (Ports + Tech tabs, 1600x960); not checked by eye: import dialog, Zones/Cost tabs, file download.
- Route tool (CAD route agent): `src/render2d/tools/route/` (keyword network or start on a port, "d"/"z" options, "=" same XY for risers, port attach via `findPortAt`/`decideAttach`, one command per route, ortho on while active), route/port drawing in ElementViews (flow arrows, risers, z labels from zoom 0.1 px/mm, hollow/filled ports incl. storage outputs), `src/ui/props/RouteProps.tsx` (needs the PropertyGrid hook-up), keys in `locales/route.ts` merged by networks.ts.
- Route limits: network must be chosen (or port-started) before the first point; ending on a port finishes the route; no snapping to the route's own earlier points; browser-checked via Playwright screenshots only; e2e/m3-route.spec.ts (UI metric asserts run once RouteProps is hooked up).
- Integration: storage section mounted in PropertyGrid (room) + StorageOverlay in Viewport2D; RouteProps hooked up; Problem tab (`src/ui/IssuesTab.tsx`, `useIssues`) lists route checks for the active alternative with a count badge (per-route "geometric only" notes filtered; scope note says layout checks come in M4).
- Alternatives: toolbar picker (`setActiveAlternative` in `src/commands/alternatives.ts`, undoable; "Alla (jämför)" = null). System > Ledning för nät presets the route network (`presetRouteNetwork`). New routes are named "<network> N".
- Demo: routes built from real port positions (`addDemoRoutes`); Alt A fuel to conveyor, Alt B fuel + flue to boiler B; flues rise to the chimney inlet (z 2400); vent duct passes a modelled penetration. Remaining demo finding by design: flue Ø400 vs boiler outlet Ø300 (reducer needed).
- QA (independent, round 1): storage numbers and route metrics verified by hand; 7 findings fixed (alternative switching, raw id in messages, network picker, issue count, truncated storage labels, storage group naming). Tests: 234 unit, 30 e2e (e2e/m3-qa-fixes.spec.ts).
- Not verified by hand: route start/end on ports in the browser (e2e only), library import/export dialogs, Zones/Cost tabs.

## Milestone 4 – 3D and geometry analysis (DONE, QA round 1 fixed 2026-11-29)
- 3D (`src/render3d/`): pure `sceneModel.ts` (Project -> shape descriptors; `toThree` maps model (x,y,z) mm -> three (x,z,-y) m), walls split around openings, floor slabs (culvert below ground), components box/elliptic cylinder, obstacles, routes as tubes in network colours, ports, zones (toggle). Lazy-loaded `Viewport3D` (958 kB chunk, 255 kB gzip) with orbit, fit, presets Iso/Topp/Front/Sida, shared selection/hover with 2D, phase styling, loading note until the first frame. Sections: horizontal cut + one vertical plane (X/Y, flip) via clipping planes; cut faces are a flat back-face fill, not true capping.
- Layout analysis (`src/analysis/layout.ts`, `analyzeAll` in index.ts): layout.collision (3D prisms; walls split around openings), door-blocked, headroom (chimneys/ducts exempt), outside-room (union of rooms), zone-blocked (zones may overlap zones), door-swing (quarter circle r = width), access (100 mm grid flood fill from doors; ACCESS_CORRIDOR_MM = 600 and 2000 mm walking height are assumptions), no-door (missing-info), clearance-unverified (one per proposed boiler). ~5 ms on the demo.
- Access limits: needs ~600 mm + one cell to find a corridor; grown obstacles keep square corners; no stairs/steps; routes not obstacles; zones reached only from doors of their own room; cylinders treated as boxes.
- Issue inspector (`src/ui/IssuesTab.tsx`, `src/ui/issues/`): severity/source filters with counts, only-selection, marker toggle, row click selects + zooms 2D, Up/Down/Enter, element chips; `src/render2d/IssueOverlay.tsx` markers + focused outline; Analys > Kontrollera layout.
- Demo: fuel feed passes a dedicated wall opening; door moved north (offset 5600). Demo issues per alternative: clearance-unverified + flue Ø300/Ø400 reducer.
- QA (independent, round 1): no blockers/majors; rules verified with scripted scenarios (collision, headroom, outside-room, zone, door swing, access 500 vs 700 mm). Fixed: demo door-blocked, 3D blank on first load (loading note), section toolbar shift. Tests: 298 unit, 37 e2e.
- Not verified: orbit feel, route z/colour detail at high resolution, isolate/layer-hidden in 3D, lag while dragging with 3D open.

## Next: Milestone 5 – Engineering and economics
Energy/fuel/lifecycle comparison of alternatives in the UI (boiler parameters, demand profile, monthly energy balance, NPV/LCOH/payback/sensitivity) with traces and limitations; storage autonomy linked to the selected boiler.
