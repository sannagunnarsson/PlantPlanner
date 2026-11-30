# PlantPlanner

Browser-based CAD and engineering workspace for industrial plant layouts. The first use case is replacing a wood-chip boiler: draw the existing boiler room, place storage, boilers and pipework per design alternative, check the layout, and compare energy, fuel and lifecycle cost. Everything runs in the browser; projects are stored in IndexedDB and exchanged as JSON files. There is no backend.

The built-in demo project and all demo component data are fictional (`isDemo: true`). They are not a real building and not manufacturer data. Results are estimates, not an approval or a compliance check.

## Run

Requires Node.js and npm.

    npm install
    npm run dev         # http://localhost:5183
    npm test            # Vitest unit tests
    npm run typecheck   # tsc, must pass with zero errors
    npm run e2e         # Playwright tests in e2e/

## Main workflow

The UI is Swedish by default (switch under Visa > Språk or Hjälp). Menu names below are Swedish, with English in brackets.

1. Arkiv > Ladda demoprojekt (File > Load demo project), or Arkiv > Nytt projekt... (New project).
2. Optionally Arkiv > Importera underlag (bild/PDF)... (Import reference) and Verktyg > Kalibrera (Tools > Calibrate) to set scale.
3. Draw the building with Rita (Draw): Vägg, Rum, Öppning, Hinder (wall, room, opening, obstacle). Lock existing elements under Ändra (Modify).
4. Place components from the Bibliotek tab (Library); edit types there. Use the Alternativ picker in the toolbar to work per design alternative ("Alla (jämför)" shows all).
5. Connect equipment with System > Ledning för nät (Systems > Route for network) or the Ledning tool.
6. Analys > Kontrollera layout (Analyze > Check layout) lists collisions, clearances, access and route problems in the Problem tab.
7. Analys > Energi och ekonomi (Energy and economics): enter inputs with sources, compare alternatives (energy, fuel, storage autonomy, NPV/LCOH/payback, sensitivity, trace).
8. Analys > Föreslå placering... (Suggest placement): ranked heuristic placements for a component in a room.
9. Visa (View) toggles 2D, 3D and split views.
10. Arkiv > Spara / Spara version... (Save / Save version) for IndexedDB (autosave runs 2 s after changes). Arkiv > Exportera ritning och data: plan drawing (SVG/PNG), schedules (CSV), report (print or save as PDF).

Command line (bottom panel): type `hjälp` for the available commands.

## Known limitations

- Heuristic placement only; route lengths are estimates and routes are not re-routed.
- Geometry checks only; no code or standards compliance. Some requirements are marked "unverified".
- Monthly energy model with constant efficiency; it cannot show peak shortfalls.
- Wall endpoints are not linked; there is no constraint solver.
- 3D: perspective camera only, section cuts are not true capping.
- Export: PDF is produced through the browser's print dialog; real print output and PNG rendering are not covered by automated tests.

See [docs/STATUS.md](docs/STATUS.md) for the milestone log and full list of known issues, [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for module structure and [docs/DECISIONS.md](docs/DECISIONS.md) for design decisions.
