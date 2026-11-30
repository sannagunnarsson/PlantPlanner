# Architecture

One authoritative document (`Project`, `src/domain/schema.ts`) drives every view. 2D, 3D, analysis, engineering, schedules and exports are pure derivations of it. Only commands change it.

## Data flow
```
schema (Zod) -> commands/*  -> store.execute(command) -> Project (Immer patches, undo/redo)
                                       |
   render2d / render3d / ui  <---------+---------> analysis, engineering, export, optimisation (pure: Project -> result)
                                       |
                              app/projectSession -> persistence (IndexedDB autosave, JSON files)
```
Views read the store and call `useProjectStore.getState().execute(cmd)`. Transient state (selection, tool, camera, panels, snap, language) lives in `store/uiStore` and is never undoable or part of the project.

## Modules (`src/`)
| Module | Purpose / entry points | Pure TS? |
|---|---|---|
| `domain/` | `schema.ts` (all types, `SCHEMA_VERSION`), `factory.ts` (`createEmptyProject`) | yes |
| `geometry/` | vec, polygon, segment, transform (ports/zones/footprint), walls/openings, snapping, SAT collision, calibration, units (`index.ts`) | yes |
| `commands/` | Command factories (`Command` = label + Immer recipe): `elements`, `modify`, `library`, `alternatives`, `engineering`, `optimisation`; `visibility.ts` (`isElementVisible`, `inActiveAlternative`) | yes |
| `store/` | `projectStore` (execute/undo/redo, history limit 200, `revision`/`dirty`), `uiStore` | no (zustand) |
| `persistence/` | `db.ts` (IndexedDB `plantplanner`: `projects`, `versions`), `fileIO.ts` (`.plantplanner.json`), `migrations.ts` (`parseProject`) | no (idb, DOM) |
| `i18n/` | `t`, `useT`, `translate(lang,key)`, `formatNumber`; one `locales/<module>.ts` per module, merged in `index.ts` | no |
| `library/` | `builtinDefinitions.ts`: built-in component definitions (data only, `isDemo`) | yes |
| `networks/` | Ports in world space, `canConnect`, `routeMetrics`, `checkRoute/checkAllRoutes` (`route.*` issues, incl. wall opening/penetration check), `reattachRoutes` (routes follow moved equipment) | yes |
| `analysis/` | `analyzeLayout` (`layout.*` rules), `analyzeAll` (layout + route checks), shared `Issue`/`IssueSeverity` (`types.ts`) | yes |
| `engineering/` | `fuel`, `storage`, `energy` (monthly), `economics`, `inputs` (Zod, `project.analysis.engineering`), `compare.ts` (`compareAlternatives`), `demoInputs`. Results are `Calc<T>` with `trace` and `limitations` | yes |
| `optimisation/` | `placement.ts`: `createPlacementRun` (chunked) / `generatePlacements` | yes |
| `export/` | `planSvg` (sheet at scale), `schedules` (CSV), `report` (self-contained HTML), `pngDpi` | yes (DOM-free; PNG rasterising is in `ui/export/png.ts`) |
| `demo/` | `demoProject.ts`: fictional boiler-room project, `isDemo: true` | yes |
| `import/` | Reference image/PDF import and calibration (pdfjs-dist), size limits | no |
| `render2d/` | SVG viewport, hit-testing, snapping glue, overlays (issues, storage, placement preview), `tools/` (draw, modify, measure, route; `InteractiveTool` registry) | no |
| `render3d/` | `sceneModel.ts` (pure Project -> shape descriptors), lazy `Viewport3D` (R3F), sections, `view3dStore` | partly |
| `ui/` | Shell (menu, toolbar, panels, property grid, status bar, command line), `ui/{engineering,export,optimisation,issues,library,storage,props}`, `tokens.css` | no |
| `app/` | `App.tsx`, `projectSession.ts` (new/open/save/versions/import/export, autosave 2 s after last change), shortcuts | no |

## Boundaries
- Pure modules (domain, geometry, commands, library, networks, analysis, engineering, optimisation, export, demo) import no React, zustand or store state. Verified by grep. Exception: `commands` imports the `Command` type from `store/projectStore` (type only).
- Intended direction: `app/ui/render*` -> `store/commands` -> `networks/analysis/engineering/geometry` -> `domain`. `analysis`, `optimisation`, `export` build on `networks`/`engineering`/`geometry`.
- Known deviations from this direction (not fixed):
  - `domain/factory` and `persistence/db` import `newId` from `commands/elements`.
  - `commands` <-> `networks` (`reattachRoutes`, `isElementVisible`) and `networks` <-> `analysis` (`Issue` type) are cyclic; `analysis`, `networks`, `optimisation` use `commands/visibility`.
  - `export/planSvg` imports geometry helpers from `render2d/shapes`; `render3d/sceneModel` imports colours from `render2d/drawStyle`.
  - `i18n` imports `store/uiStore` (current language), so `export` (via `translate`) depends on it transitively.
  - `render2d` imports stores from `ui/issues` and `ui/optimisation`; `import/` imports `ui` and stores; `ui` and `app` import each other.

## Conventions
- Units: mm, degrees (CCW, 0 deg = +X), Y-up plan, Z up; kW, kWh/MWh, SEK, kg, m3. Unit goes in the field name. Never store pixels.
- Component instances: `position` = footprint centre; definition-local ports/zones are transformed by `rotationDeg`, `mirrored`, `baseElevationMm`. Editing a definition updates all instances.
- Openings are parametric (`hostWallId` + `offsetAlongMm`). Wall endpoints are not linked (DECISIONS #10).
- Alternatives: an element with empty `alternativeIds` is in every alternative, otherwise only in those listed. `activeAlternativeId` (null = all) filters views and analyses.
- Issues: one `Issue` model (rule id, severity `collision | warning | missing-info | unverified`, i18n message key, element ids, optional location). Checks never claim a layout is approved.
- Engineering inputs are free-form `project.analysis.engineering`, validated on read (`readEngineeringInputs`); every number carries a source (`manufacturer | user-estimate | demo | unknown`).
- Persistence: `SCHEMA_VERSION` (currently 1); `parseProject` migrates and Zod-validates everything loaded from IndexedDB or files. Autosave writes the working copy; named versions are snapshots. No backend.
- i18n: all UI strings via `t('module.key')`, Swedish default with English fallback, language kept in `localStorage` (`pp.lang`). Calculations return keys, not text.
- 2D rendering: SVG in world coordinates in a `<g transform>`, screen Y flipped; strokes use `vector-effect: non-scaling-stroke`. 3D maps model (x,y,z) mm to three (x,z,-y) m.
- Styling: tokens only in `src/ui/tokens.css`; icons from lucide-react.
