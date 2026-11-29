import type { LocaleBundle } from '../index';

/** Keys prefixed 'v3d.'. [key, sv, en] */
const rows: Array<[string, string, string]> = [
  ['v3d.loading', 'Laddar 3D-vy …', 'Loading 3D view …'],
  ['v3d.label', '3D-vy', '3D view'],
  ['v3d.toolbar', '3D-verktyg', '3D tools'],
  ['v3d.empty', 'Inget att visa i 3D', 'Nothing to show in 3D'],
  ['v3d.noWebgl', '3D-vyn kräver WebGL, som inte är tillgängligt i den här webbläsaren.', 'The 3D view needs WebGL, which is not available in this browser.'],
  ['v3d.fit', 'Zooma till allt', 'Zoom to extents'],
  ['v3d.presets', 'Vyriktning', 'View direction'],
  ['v3d.preset.iso', 'Iso', 'Iso'],
  ['v3d.preset.isoFull', 'Isometrisk vy', 'Isometric view'],
  ['v3d.preset.top', 'Topp', 'Top'],
  ['v3d.preset.topFull', 'Ovanifrån', 'Top view'],
  ['v3d.preset.front', 'Front', 'Front'],
  ['v3d.preset.frontFull', 'Framifrån (från söder)', 'Front view (from south)'],
  ['v3d.preset.side', 'Sida', 'Side'],
  ['v3d.preset.sideFull', 'Från sidan (från öster)', 'Side view (from east)'],
  ['v3d.zones', 'Visa servicezoner', 'Show service zones'],
  ['v3d.hsection', 'Horisontellt snitt', 'Horizontal section'],
  ['v3d.hsectionHint', 'Klipper bort allt ovanför snitthöjden. Snittytor visas som platt fyllning (baksidor), inte som riktig kapning.', 'Clips everything above the cut height. Cut faces are shown as flat fill (back faces), not true capping.'],
  ['v3d.cutHeight', 'Snitthöjd (mm)', 'Cut height (mm)'],
  ['v3d.vsection', 'Vertikalt snitt', 'Vertical section'],
  ['v3d.vsectionHint', 'Klipper modellen med ett vertikalt plan vinkelrätt mot X eller Y. Snittytor visas som platt fyllning (baksidor), inte som riktig kapning.', 'Clips the model with a vertical plane perpendicular to X or Y. Cut faces are shown as flat fill (back faces), not true capping.'],
  ['v3d.axis', 'Snittplanets axel', 'Section plane axis'],
  ['v3d.axisX', 'X', 'X'],
  ['v3d.axisY', 'Y', 'Y'],
  ['v3d.position', 'Läge (mm)', 'Position (mm)'],
  ['v3d.flip', 'Vänd snittsida', 'Flip section side'],
  ['v3d.help', 'Vänster: rotera · Höger: panorera · Hjul: zooma · Klick: markera (Skift/Ctrl lägger till)', 'Left: orbit · Right: pan · Wheel: zoom · Click: select (Shift/Ctrl adds)'],
];

const bundle: LocaleBundle = {
  sv: Object.fromEntries(rows.map(([k, sv]) => [k, sv])),
  en: Object.fromEntries(rows.map(([k, , en]) => [k, en])),
};
export default bundle;
