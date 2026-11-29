# Status

## Milestone 1 – Foundation (in progress)
- [x] Scaffold (Vite/React/TS strict, Tailwind v4, Vitest, Playwright)
- [x] Domain schema, project factory, command store with undo/redo
- [x] Persistence: IndexedDB, versions, JSON IO, migrations
- [x] Geometry kernel + tests
- [x] App shell, design system, i18n (UI agent): menubar, toolbar, project/library/layers panels, property grid, issues/history/command-line tabs, status bar, resizable panels, project dialogs + autosave (2 s). Browser-checked at ~1000x600 only (pane limit).
  - Command line extension hook: `registerCommandHandler` in src/ui/commandLine.ts. Layer commands: src/ui/layerCommands.ts. 3D pane is a labelled note until milestone 4.
- [ ] Integration, browser check, QA review
- [x] Engineering (`src/engineering`): fuel LHV_ar (decision #8), storage autonomy, monthly energy balance, economics (NPV/LCOH/payback/sensitivity). All return `Calc<T>` (ok/errors) with `trace` + `limitations` i18n keys; `eng.*` keys in sv/en.
- Engineering assumptions: monthly (not hourly) model; months with avg load < min output = on/off cycling at min output; distribution loss raises required boiler output (demand/(1-loss)); economics in real terms, payback ignores residual value; extraction flags never change volume (only deadVolumeM3).
- Demo monthly profile in energy.ts is fictional (HDD-like), flagged via `usingDemoProfile`.
- Geometry (`src/geometry`, 60 tests): vec, polygon (shoelace, PIP, self-intersection, miter offset), segment (intersect/trim/extend), transform (T·R·Mirror, ports/zones/footprint), walls/openings, snapping, collision (SAT + concave overlap + prisms), calibration, units.
- Geometry conventions: touching = not overlapping (shared boundary only); snap priority endpoint/port > intersection > midpoint > center > perpendicular > nearest > grid, then ortho/angle constraint (length grid-rounded).
- Geometry limits: offsetPolygon has no miter limit and no self-intersection repair; no holes; coordinate input uses ';' separator (',' only when unambiguous).
- 2D viewport (CAD agent, `src/render2d`): SVG plan with adaptive grid, all element types, selection (click/window/crossing box), drag-move with snapping (one `moveElements` per drag), arrow nudge, context menu, fit-to-extents (`fitToExtents`, `zoom fit`/`zooma`). Pure logic + tests: viewTransform, hitTest/shapes. Drawing tools not built (milestone 2); labels are fixed pixel size so they overlap when zoomed far out.
- Door swing convention: `left-*` hinges at wall-start side, `*-in` swings to the wall's left-hand side. Rooms/reference images are backdrops: drag from them starts a box select, click selects.

## Known issues
(none yet)
