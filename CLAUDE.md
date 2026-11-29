# PlantPlanner – development instructions

Browser-based CAD + engineering workspace for industrial plant layouts (first use case: wood-chip boiler replacement). React 19 + TypeScript (strict) + Vite + Zustand/Immer + Zod + SVG 2D + React Three Fiber 3D + IndexedDB.

## Commands
- `npm run dev` – dev server on http://localhost:5183
- `npm test` – Vitest unit tests (`src/**/*.test.ts`)
- `npm run typecheck` – must pass with zero errors
- `npm run e2e` – Playwright (`e2e/`)

## Hard rules
- Read docs/ARCHITECTURE.md before touching a module; respect module boundaries.
- Domain model lives ONLY in `src/domain/schema.ts`. Lengths in mm, angles in degrees CCW, Y-up world, Z up. Never store pixels.
- Mutate the project ONLY through `useProjectStore.getState().execute(command)` (undoable). Command factories go in `src/commands/`.
- Engineering/geometry code is pure TypeScript with no React imports, and has unit tests.
- All UI strings go through `t('key')` (`src/i18n`). Swedish is default; code and docs in English.
- Colours/sizes only via tokens in `src/ui/tokens.css`. Icons: lucide-react only. No emojis, gradients, glassmorphism, large cards.
- Never fake functionality: no placeholder buttons, no invented manufacturer data, no "simulated success". Unimplemented = omitted or visibly marked planned.
- Demo data must be labelled fictional (`isDemo: true`).
- Update docs/STATUS.md when finishing a task (keep it short).
