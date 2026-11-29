# Architecture

One authoritative document (`Project`, `src/domain/schema.ts`) drives every view. 2D, 3D, analysis, schedules and exports are all pure derivations of it.

```
src/
  domain/        Zod schema = types, factory (empty project), units           (no deps)
  geometry/      Pure geometry kernel: vectors, polygons, transforms, snapping,
                 intersections, collision (SAT), calibration, offset           (domain)
  commands/      Command factories (label + Immer recipe)                     (domain, geometry)
  store/         projectStore (document + undo/redo via Immer patches)
                 uiStore (selection, tool, camera, panels, snap; transient)
  persistence/   IndexedDB (projects, named versions), JSON file IO, migrations
  i18n/          t(key) with sv/en dictionaries
  ui/            App shell: menubar, toolbar, panels, property grid, status bar
  render2d/      SVG plan renderer + interaction tools (reads stores, emits commands)
  render3d/      R3F scene generated from the same Project
  library/       Built-in demo component definitions (data only)
  networks/      Port world transforms, route metrics, compatibility
  engineering/   Energy, fuel, storage, economics (pure, unit-tested)
  analysis/      Layout rules -> Issue[] (collision, clearance, access)
  optimisation/  Heuristic layout generator + scoring
  export/        SVG / PNG / CSV / PDF report
  demo/          Fictional demonstration project
```

Dependency direction: `ui/render*` -> `store/commands` -> `geometry/engineering/analysis` -> `domain`. Pure modules never import React or stores.

## Key conventions
- Units: mm, degrees (CCW, 0° = +X), kW (power), kWh/MWh (energy), SEK (money), kg, m³. Unit goes in the field name.
- Component instances: `position` = footprint centre in world plan; definition-local ports/zones are transformed by `rotationDeg`, `mirrored`, `baseElevationMm`.
- Openings are parametric: `hostWallId` + `offsetAlongMm`; moving a wall moves its openings.
- Alternatives: element with empty `alternativeIds` is in every alternative; otherwise only those listed. `activeAlternativeId` filters views.
- Undo/redo: every `execute(command)` stores Immer patches + inverse patches (limit 200).
- Persistence: versioned schema (`SCHEMA_VERSION`), migrations in `persistence/migrations.ts`, everything validated with Zod on load/import.
- 2D rendering: SVG in world coordinates inside a `<g transform>`; screen Y is flipped. Stroke widths in screen px via `vector-effect: non-scaling-stroke`.
