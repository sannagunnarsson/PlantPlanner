import type { LocaleBundle } from '../index';

const rows: Array<[string, string, string]> = [
  ['canvas.aria', 'Planritning', 'Plan drawing'],
  ['canvas.menu.fit', 'Zooma till allt', 'Zoom to fit'],
  ['canvas.menu.lock', 'Lås', 'Lock'],
  ['canvas.menu.unlock', 'Lås upp', 'Unlock'],
  ['canvas.menu.hide', 'Dölj', 'Hide'],
  ['canvas.menu.delete', 'Ta bort', 'Delete'],
  ['canvas.locked', 'Objektet är låst och kan inte ändras', 'The object is locked and cannot be changed'],
  ['canvas.lockedSome', '{n} låsta objekt ändrades inte', '{n} locked object(s) were not changed'],
  ['canvas.zoomFit', 'Zoomade till allt', 'Zoomed to extents'],
  ['canvas.elevation', 'Nivå {z} m', 'Level {z} m'],
  ['canvas.missingDef', 'Saknar komponentdefinition', 'Missing component definition'],
  ['canvas.moveDelta', 'Flytta {dx}; {dy} mm', 'Move {dx}; {dy} mm'],
  ['canvas.snap.endpoint', 'Ändpunkt', 'Endpoint'],
  ['canvas.snap.port', 'Anslutning', 'Port'],
  ['canvas.snap.intersection', 'Skärning', 'Intersection'],
  ['canvas.snap.midpoint', 'Mittpunkt', 'Midpoint'],
  ['canvas.snap.center', 'Centrum', 'Centre'],
  ['canvas.snap.perpendicular', 'Vinkelrät', 'Perpendicular'],
  ['canvas.snap.nearest', 'Närmast', 'Nearest'],
  ['canvas.snap.grid', 'Rutnät', 'Grid'],
  ['canvas.snap.ortho', 'Ortho', 'Ortho'],
  ['canvas.snap.angle', 'Vinkel', 'Angle'],
];

const bundle: LocaleBundle = { sv: {}, en: {} };
for (const [k, sv, en] of rows) {
  bundle.sv[k] = sv;
  bundle.en[k] = en;
}
export default bundle;
