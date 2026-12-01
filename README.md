# PlantPlanner

Browser-based CAD and engineering workspace for industrial plant layouts. The first use case is replacing a wood-chip boiler: draw the existing boiler room, place storage, boilers and pipework per design alternative, check the layout, and compare energy, fuel and lifecycle cost. Everything runs in the browser; projects are stored in IndexedDB and exchanged as JSON files. There is no backend. A Vercel deployment additionally loads Vercel Web Analytics (page views; no project data); GitHub Pages and local builds do not.

The built-in demo project and all demo component data are fictional (`isDemo: true`). They are not a real building and not manufacturer data. Results are estimates, not an approval or a compliance check.

Live app: https://sannagunnarsson.github.io/PlantPlanner/ (deployed from `main` by GitHub Actions). Your projects stay in your own browser.

## Run

Requires Node.js and npm.

    npm install
    npm run dev         # http://localhost:5183
    npm test            # Vitest unit tests
    npm run typecheck   # tsc, must pass with zero errors
    npm run e2e         # Playwright tests in e2e/

## Main workflow

The UI is Swedish by default (switch under Visa > Språk or Hjälp). Menu names below are Swedish, with English in brackets.

1. Arkiv > Ladda demoprojekt (File > Load demo project) or Arkiv > Öppna exempel: enkelt pannrum (a small fictional example, opened as a new copy), or Arkiv > Nytt projekt... (New project).
2. Optionally Arkiv > Importera underlag (bild/PDF)... (Import reference) and Verktyg > Kalibrera (Tools > Calibrate) to set scale.
3. Draw the building with Rita (Draw): Vägg, Rum, Öppning, Hinder (wall, room, opening, obstacle). Lock existing elements under Ändra (Modify).
4. Place components from the Bibliotek tab (Library); edit types there. Use the Alternativ picker in the toolbar to work per design alternative ("Alla (jämför)" shows all).
5. Connect equipment with System > Ledning för nät (Systems > Route for network) or the Ledning tool.
6. Analys > Kontrollera layout (Analyze > Check layout) lists collisions, clearances, access and route problems in the Problem tab.
7. Analys > Energi och ekonomi (Energy and economics): enter inputs with sources, compare alternatives (energy, fuel, storage autonomy, NPV/LCOH/payback, sensitivity, trace).
8. Analys > Föreslå placering... (Suggest placement): ranked heuristic placements for a component in a room.
9. Visa (View) toggles 2D, 3D and split views.
10. Edit directly on the canvas: select an object and drag its handles, or type exact values in Egenskaper (Properties). In the project tree: double-click zooms, F2 renames, right-click opens the menu, Delete warns about dependent objects.
11. Arkiv > Spara / Spara version... (Save / Save version) for IndexedDB (autosave runs 2 s after changes). Arkiv > Exportera ritning och data: plan drawing (SVG/PNG), schedules (CSV), report (print or save as PDF).

Command line (bottom panel): type `hjälp` for the available commands.

## Known limitations

- Heuristic placement only; route lengths are estimates and routes are not re-routed.
- Geometry checks only; no code or standards compliance. Some requirements are marked "unverified".
- Monthly energy model with constant efficiency; it cannot show peak shortfalls.
- Walls that share an end point follow each other when an end is edited; there is no general constraint solver. T-joints are not linked.
- 3D: perspective camera only, section cuts are not true capping.
- Export: PDF is produced through the browser's print dialog; real print output and PNG rendering are not covered by automated tests.

See [docs/STATUS.md](docs/STATUS.md) for the milestone log and full list of known issues, [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for module structure and [docs/DECISIONS.md](docs/DECISIONS.md) for design decisions.
