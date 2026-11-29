import type { LocaleBundle } from '../index';

/** Keys prefixed 'ana.'. Layout rule messages: 'ana.layout.<rule>' with named vars. */
const bundle: LocaleBundle = {
  sv: {
    'ana.layout.collision': 'Krock: {a} överlappar {b}.',
    'ana.layout.headroom': '{name} når {topMm} mm, över takhöjden {ceilingMm} mm i {room}.',
    'ana.layout.outside-room': '{name} ligger inte helt inom något rum på planet.',
    'ana.layout.zone-blocked': 'Zon för {name} ({zones}) överlappar {blocker}.',
    'ana.layout.door-blocked': '{name} står i dörröppningen {door}.',
    'ana.layout.door-swing': '{name} ligger inom svängområdet för {door}.',
    'ana.layout.access':
      'Zon för {name} ({zones}) nås inte från någon dörr i {room} med fri passage {corridorMm} mm (antagande).',
    'ana.layout.no-door': '{room} saknar dörr – åtkomst kunde inte kontrolleras.',
    'ana.layout.clearance-unverified':
      'Serviceavstånd för {name} kommer från komponentdefinitionen. Verifiera mot tillverkarens installationsanvisning och gällande krav.',
  },
  en: {
    'ana.layout.collision': 'Collision: {a} overlaps {b}.',
    'ana.layout.headroom': '{name} reaches {topMm} mm, above the ceiling height {ceilingMm} mm in {room}.',
    'ana.layout.outside-room': '{name} is not fully inside any room on its level.',
    'ana.layout.zone-blocked': 'Zone of {name} ({zones}) overlaps {blocker}.',
    'ana.layout.door-blocked': '{name} stands in the door opening {door}.',
    'ana.layout.door-swing': '{name} is inside the swing area of {door}.',
    'ana.layout.access':
      'Zone of {name} ({zones}) cannot be reached from any door of {room} with a free passage of {corridorMm} mm (assumption).',
    'ana.layout.no-door': '{room} has no door – access could not be checked.',
    'ana.layout.clearance-unverified':
      "Service clearances for {name} come from the component definition. Verify against the manufacturer's installation instructions and applicable requirements.",
  },
};
export default bundle;
