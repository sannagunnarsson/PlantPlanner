import type { LocaleBundle } from '../index';

/** Keys prefixed 'insp.'. Issue inspector (milestone 4). */
const rows: [string, string, string][] = [
  ['insp.filters', 'Filter för problem', 'Issue filters'],
  ['insp.show', 'visa', 'show'],
  ['insp.hide', 'dölj', 'hide'],
  ['insp.source', 'Källa', 'Source'],
  ['insp.source.all', 'Alla', 'All'],
  ['insp.source.layout', 'Layout', 'Layout'],
  ['insp.source.route', 'Ledning', 'Route'],
  ['insp.onlySelection', 'Endast markering', 'Only selection'],
  ['insp.markers', 'Visa problemmarkörer', 'Show issue markers'],
  ['insp.scopeShort', 'Ledning + layout, aktivt alternativ', 'Route + layout, active alternative'],
  ['insp.scope', 'Visar ledningskontroller och layoutkontroller (kollision, frigång, åtkomst) för aktivt alternativ. Kontrollerna är geometriska; en tom lista betyder inte att layouten är godkänd.', 'Shows route checks and layout checks (collision, clearance, access) for the active alternative. The checks are geometric; an empty list does not mean the layout is approved.'],
  ['insp.none', 'Inga problem hittades av de kontroller som finns i aktivt alternativ. Det betyder inte att layouten är godkänd.', 'The available checks found no issues in the active alternative. This does not mean the layout is approved.'],
  ['insp.noMatch', 'Inga problem matchar filtren.', 'No issues match the filters.'],
  ['insp.zoomElement', 'Markera och zooma till objektet', 'Select and zoom to the element'],
  ['insp.atPoint', 'Plats i planen', 'Location in the plan'],
  ['insp.cat.diameter-mismatch', 'Dimension', 'Diameter'],
  ['insp.cat.endpoint-detached', 'Anslutning', 'Connection'],
  ['insp.cat.flue-slope', 'Rökgaslutning', 'Flue slope'],
  ['insp.cat.inclination', 'Lutning', 'Inclination'],
  ['insp.cat.obstacle', 'Hinder', 'Obstacle'],
  ['insp.cat.opening-clearance', 'Håltagning', 'Opening clearance'],
  ['insp.cat.port-direction', 'Flödesriktning', 'Flow direction'],
  ['insp.cat.port-missing', 'Anslutning saknas', 'Port missing'],
  ['insp.cat.port-network', 'Nätkompatibilitet', 'Network match'],
  ['insp.cat.route-crossing', 'Korsning', 'Crossing'],
  ['insp.cat.collision', 'Kollision', 'Collision'],
  ['insp.cat.clearance', 'Frigång', 'Clearance'],
  ['insp.cat.access', 'Åtkomst', 'Access'],
  ['insp.cat.clearance-unverified', 'Frigång (verifieras)', 'Clearance (verify)'],
  ['insp.cat.door-blocked', 'Dörröppning', 'Door opening'],
  ['insp.cat.door-swing', 'Dörrslag', 'Door swing'],
  ['insp.cat.headroom', 'Takhöjd', 'Headroom'],
  ['insp.cat.no-door', 'Dörr saknas', 'No door'],
  ['insp.cat.outside-room', 'Utanför rum', 'Outside room'],
  ['insp.cat.zone-blocked', 'Serviceyta', 'Service zone'],
];

const bundle: LocaleBundle = { sv: {}, en: {} };
for (const [k, sv, en] of rows) { bundle.sv[k] = sv; bundle.en[k] = en; }
export default bundle;
