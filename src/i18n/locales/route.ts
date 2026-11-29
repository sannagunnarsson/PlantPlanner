/** Route tool + route property keys (merged into the networks bundle: see locales/networks.ts). */
import type { LocaleBundle } from '../index';

const rows: Array<[string, string, string]> = [
  ['route.prompt.chooseNet', 'Ledning – välj nätverk (bränsle, framledning, retur, ventilation, rökgas, el, egen) eller starta på en port  [d diameter · z nivå]', 'Route – choose network (fuel, supply, return, vent, flue, elec, custom) or start on a port  [d diameter · z elevation]'],
  ['route.prompt.start', 'Ledning {net} – startpunkt (klicka, x;y eller port)  [d {d} mm · z {z} mm]', 'Route {net} – start point (click, x;y or port)  [d {d} mm · z {z} mm]'],
  ['route.prompt.next', 'Ledning {net} – nästa punkt: längd, @dx;dy, @längd<vinkel, = (samma XY)  [z {z} mm · d {d} mm · Enter klar · Backsteg ångra]', 'Route {net} – next point: length, @dx;dy, @length<angle, = (same XY)  [z {z} mm · d {d} mm · Enter done · Backspace undo]'],
  ['route.net.chosen', 'Nätverk: {net}', 'Network: {net}'],
  ['route.opt.z', 'Nivå z = {v} mm för kommande punkter', 'Elevation z = {v} mm for the next points'],
  ['route.opt.d', 'Diameter = {v} mm', 'Diameter = {v} mm'],
  ['route.err.chooseNet', 'Välj nätverk först (t.ex. "framledning", "bränsle") eller starta på en port', 'Choose a network first (e.g. "supply", "fuel") or start on a port'],
  ['route.err.netLocked', 'Nätverket styrs av startporten ({net}) och kan inte ändras', 'The network is set by the start port ({net}) and cannot be changed'],
  ['route.err.netStarted', 'Nätverket kan inte ändras efter första punkten', 'The network cannot be changed after the first point'],
  ['route.err.startIncompat', 'Porten "{port}" ({pnet}) passar inte nätverket {net}. Välj en annan startpunkt.', 'Port "{port}" ({pnet}) does not fit network {net}. Pick another start point.'],
  ['route.err.endIncompat', 'Porten "{port}" ({pnet}) är inte kompatibel med {net}. Punkten lades inte till; välj annan punkt eller avsluta fri med Enter.', 'Port "{port}" ({pnet}) is not compatible with {net}. The point was not added; pick another point or finish unattached with Enter.'],
  ['route.err.noPrev', '"=" kräver en föregående punkt', '"=" needs a previous point'],
  ['route.err.dup', 'Punkten ligger redan där (samma x, y och z)', 'That point already exists (same x, y and z)'],
  ['route.err.tooFew', 'En ledning behöver minst 2 punkter', 'A route needs at least 2 points'],
  ['route.err.noZ', 'Ange nivå, t.ex. "z 2400"', 'Enter an elevation, e.g. "z 2400"'],
  ['route.attached', 'Ansluten till {port}', 'Attached to {port}'],
  ['route.created', 'Ledning skapad: {n} punkter, {len} m ({net}){att}', 'Route created: {n} points, {len} m ({net}){att}'],
  ['route.created.from', ', från {port}', ', from {port}'],
  ['route.created.to', ', till {port}', ', to {port}'],
  ['route.live', '{len} mm · {inc}° · z {z}', '{len} mm · {inc}° · z {z}'],
  ['route.help', 'Ledning: nätverk bränsle/framledning/retur/ventilation/rökgas/el/egen · d 80 diameter · z 2400 nivå för nästa punkter · = samma XY (stigarledning, skriv z först) · start/slut på port ansluter · Enter avslutar fri · Shift växlar ortho.', 'Route: network fuel/supply/return/vent/flue/elec/custom · d 80 diameter · z 2400 elevation for next points · = same XY (riser, type z first) · start/end on a port attaches · Enter finishes unattached · Shift toggles ortho.'],

  ['route.props.connections', 'Anslutningar', 'Connections'],
  ['route.props.from', 'Ansluten från', 'Connected from'],
  ['route.props.to', 'Ansluten till', 'Connected to'],
  ['route.props.none', 'ej ansluten', 'not connected'],
  ['route.props.portMissing', '{port} (porten saknas)', '{port} (port missing)'],
  ['route.props.metrics', 'Mått', 'Metrics'],
  ['route.props.totalLength', 'Total längd', 'Total length'],
  ['route.props.planLength', 'Planlängd', 'Plan length'],
  ['route.props.elevDiff', 'Höjdskillnad', 'Elevation difference'],
  ['route.props.bends', 'Böjar', 'Bends'],
  ['route.props.noBends', 'inga', 'none'],
  ['route.props.maxIncl', 'Max lutning', 'Max inclination'],
  ['route.props.segments', 'Segment', 'Segments'],
  ['route.props.segLength', 'Längd', 'Length'],
  ['route.props.segRise', 'Stig', 'Rise'],
  ['route.props.segIncl', 'Lutning', 'Incl.'],
  ['route.props.checks', 'Kontroller', 'Checks'],
  ['route.props.noIssues', 'Inga anmärkningar från den geometriska kontrollen', 'No findings from the geometric check'],
  ['route.props.points', 'Punkter (x, y, z)', 'Points (x, y, z)'],
  ['route.props.point', 'Punkt {n}', 'Point {n}'],
  ['route.props.sev.collision', 'Kollision', 'Collision'],
  ['route.props.sev.warning', 'Varning', 'Warning'],
  ['route.props.sev.missing-info', 'Uppgift saknas', 'Missing information'],
  ['route.props.sev.unverified', 'Ej verifierad', 'Unverified'],
  ['route.props.note', 'Geometrisk kontroll – mekanisk/hydraulisk funktion ej verifierad', 'Geometric check – mechanical/hydraulic function not verified'],
];

const bundle: LocaleBundle = { sv: {}, en: {} };
for (const [k, sv, en] of rows) {
  bundle.sv[k] = sv;
  bundle.en[k] = en;
}
export default bundle;
