# Decisions

1. **SVG (not Konva/canvas) for 2D.** Hundreds–low thousands of objects is well within SVG limits; gives free SVG export, crisp vector output, DOM hit-testing and accessibility. Revisit if a project exceeds ~5k elements.
2. **Zod schemas are the single source of types** and validate persisted/imported data.
3. **Immer patches for undo/redo** instead of hand-written inverse commands: correct by construction, compact history.
4. **Degrees, not radians, in the model** so 90° rotations stay exact and match user input.
5. **No backend.** IndexedDB for projects and named versions; JSON files for exchange.
6. **IBM Plex Sans** with tabular figures for all UI: technical, compact, good numerals; self-hosted via @fontsource (offline).
7. **Tailwind v4 with a token theme** (`src/ui/tokens.css`); no component library – small own primitives, fewer deps.
8. **Fuel heating value convention:** fuel energy is computed from the *as-received* lower heating value (LHV_ar, kWh/kg) derived once from dry LHV and moisture (wet basis). Boiler efficiency is applied to LHV_ar. Moisture is never applied twice.
9. **Engineering results are estimates.** Every calculation exposes formula, inputs with units, and limitations.
10. **Supported drawing constraints (milestone 2):** ortho (F8, Shift toggles), angle step, typed length/angle ("@len<ang", plain length along the cursor direction), grid, object snaps, opening↔host-wall association (parametric `offsetAlongMm`), locked elements (not movable/editable). Arbitrary parametric constraints between objects (parallel, equal, fixed distance) are NOT supported – no constraint solver; this is stated in the `hjälp` command output. **Wall endpoints are NOT linked:** walls in a chain only share equal endpoint values at creation; editing/moving one wall (grips, property grid, length/angle edit) does not move connected walls, and there is no join/corner clean-up. Typed dimension offsets are signed (positive = left of a→b). Stored coordinates are rounded to 0.001 mm (`roundMm`).
