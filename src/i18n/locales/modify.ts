import type { LocaleBundle } from '../index';

/** Modify tools (move/copy/rotate/mirror/offset/trim/extend/align), menu, property additions and history labels. */
const rows: Array<[string, string, string]> = [
  // Tool names (used by the command line and planned/active tool notices)
  ['shell.tool.move', 'Flytta', 'Move'],
  ['shell.tool.copy', 'Kopiera', 'Copy'],
  ['shell.tool.rotate', 'Rotera', 'Rotate'],
  ['shell.tool.mirror', 'Spegla', 'Mirror'],
  ['shell.tool.offset', 'Förskjut', 'Offset'],
  ['shell.tool.trim', 'Trimma', 'Trim'],
  ['shell.tool.extend', 'Förläng', 'Extend'],
  ['shell.tool.align', 'Justera', 'Align'],

  // Prompts
  ['mod.pickObjects', 'Välj objekt (klicka, Enter när klar)', 'Select objects (click, Enter when done)'],
  ['mod.nothingSelected', 'Inget objekt valt', 'No objects selected'],
  ['mod.base', 'Ange baspunkt (eller @dx;dy för förflyttning)', 'Specify base point (or @dx;dy for a displacement)'],
  ['mod.target', 'Ange målpunkt, avstånd eller @dx;dy', 'Specify target point, distance or @dx;dy'],
  ['mod.copyTarget', 'Ange målpunkt (Enter avslutar)', 'Specify target point (Enter to finish)'],
  ['mod.pivot', 'Ange rotationscentrum', 'Specify rotation centre'],
  ['mod.refAngle', 'Klicka referenspunkt, skriv vinkel i grader, eller Enter för 0°', 'Click a reference point, type an angle in degrees, or Enter for 0°'],
  ['mod.rotTarget', 'Ange ny riktning (klicka) eller vinkel i grader (referens {ref}°)', 'Specify new direction (click) or angle in degrees (reference {ref}°)'],
  ['mod.axis1', 'Ange spegelaxelns första punkt (k = behåll original: {state})', 'Specify first axis point (k = keep original: {state})'],
  ['mod.axis2', 'Ange spegelaxelns andra punkt (k = behåll original: {state})', 'Specify second axis point (k = keep original: {state})'],
  ['mod.keep.on', 'på', 'on'],
  ['mod.keep.off', 'av', 'off'],
  ['mod.keep.onMsg', 'Originalen behålls', 'Originals are kept'],
  ['mod.keep.offMsg', 'Originalen ersätts', 'Originals are replaced'],
  ['mod.offsetDist', 'Ange förskjutningsavstånd (skriv mått eller klicka två punkter)', 'Specify offset distance (type a length or click two points)'],
  ['mod.offsetDist2', 'Klicka andra punkten för avståndet', 'Click the second point for the distance'],
  ['mod.offsetDistSet', 'Förskjutningsavstånd {d} mm', 'Offset distance {d} mm'],
  ['mod.offsetPick', 'Välj vägg eller rum att förskjuta ({d} mm; skriv nytt mått för att ändra)', 'Select a wall or room to offset ({d} mm; type a length to change)'],
  ['mod.offsetSide', 'Klicka på den sida som den nya kopian ska hamna på', 'Click the side for the new copy'],
  ['mod.offsetNeedWallRoom', 'Bara väggar och rum kan förskjutas', 'Only walls and rooms can be offset'],
  ['mod.offsetInvalid', 'Förskjutningen ger en ogiltig form (självkorsande eller kollapsad)', 'The offset gives an invalid shape (self-intersecting or collapsed)'],
  ['mod.trimBoundary', 'Välj skärande vägg', 'Select the cutting wall'],
  ['mod.trimTarget', 'Klicka på den väggdel som ska tas bort (Enter = ny skärande vägg)', 'Click the wall part to remove (Enter = new cutting wall)'],
  ['mod.extBoundary', 'Välj gränsvägg att förlänga till', 'Select the boundary wall to extend to'],
  ['mod.extTarget', 'Klicka på väggen nära den ände som ska förlängas (Enter = ny gränsvägg)', 'Click the wall near the end to extend (Enter = new boundary)'],
  ['mod.needWall', 'Välj en vägg', 'Select a wall'],
  ['mod.trimNoCross', 'Väggen korsar inte den skärande väggen', 'The wall does not cross the cutting wall'],
  ['mod.extNoReach', 'Väggen kan inte förlängas till gränsväggen', 'The wall cannot be extended to the boundary wall'],
  ['mod.alignMode', 'Skriv justering: vänster, höger, topp, botten, cx, cy (f = referens: {ref})', 'Type alignment: left, right, top, bottom, cx, cy (f = reference: {ref})'],
  ['mod.ref.first', 'första objektet', 'first object'],
  ['mod.ref.bounds', 'markeringens ram', 'selection bounds'],
  ['mod.alignUsage', 'Använd: justera vänster|höger|topp|botten|cx|cy', 'Use: align left|right|top|bottom|cx|cy'],
  ['mod.distributeUsage', 'Använd: fördela x|y', 'Use: distribute x|y'],
  ['mod.needTwo', 'Markera minst två objekt', 'Select at least two objects'],
  ['mod.needThree', 'Markera minst tre objekt', 'Select at least three objects'],

  // Results
  ['mod.moved', '{n} objekt flyttade', '{n} object(s) moved'],
  ['mod.copied', '{n} objekt kopierade', '{n} object(s) copied'],
  ['mod.copyDone', '{n} kopior skapade', '{n} copies made'],
  ['mod.rotated', '{n} objekt roterade {deg}°', '{n} object(s) rotated {deg}°'],
  ['mod.mirrored', '{n} objekt speglade', '{n} object(s) mirrored'],
  ['mod.mirroredCopy', '{n} objekt speglade (original behållna)', '{n} object(s) mirrored (originals kept)'],
  ['mod.trimmed', 'Väggen trimmad', 'Wall trimmed'],
  ['mod.extended', 'Väggen förlängd', 'Wall extended'],
  ['mod.aligned', '{n} objekt justerade', '{n} object(s) aligned'],

  // Input errors
  ['mod.err.empty', 'Tomt värde', 'Empty value'],
  ['mod.err.invalid-number', 'Ogiltigt tal', 'Invalid number'],
  ['mod.err.invalid-unit', 'Ogiltig enhet', 'Invalid unit'],
  ['mod.err.ambiguous-separator', 'Oklar separator – använd ; mellan X och Y', 'Ambiguous separator – use ; between X and Y'],
  ['mod.err.no-reference-point', 'Relativ inmatning kräver en föregående punkt', 'Relative input needs a previous point'],

  // Menu
  ['mod.menu.rotate90', 'Rotera 90°', 'Rotate 90°'],
  ['mod.menu.align', 'Justera', 'Align'],
  ['mod.menu.distribute', 'Fördela', 'Distribute'],
  ['mod.menu.distributeX', 'Horisontellt', 'Horizontally'],
  ['mod.menu.distributeY', 'Vertikalt', 'Vertically'],
  ['mod.menu.group', 'Gruppera', 'Group'],
  ['mod.menu.ungroup', 'Dela upp grupp', 'Ungroup'],
  ['mod.menu.isolate', 'Isolera', 'Isolate'],
  ['mod.menu.isolateEnd', 'Avsluta isolering', 'End isolation'],
  ['mod.align.left', 'Vänsterkant', 'Left edges'],
  ['mod.align.right', 'Högerkant', 'Right edges'],
  ['mod.align.top', 'Överkant', 'Top edges'],
  ['mod.align.bottom', 'Underkant', 'Bottom edges'],
  ['mod.align.centerX', 'Centrera horisontellt', 'Centre horizontally'],
  ['mod.align.centerY', 'Centrera vertikalt', 'Centre vertically'],

  // Property grid
  ['mod.prop.angle', 'Vinkel', 'Angle'],
  ['mod.prop.perimeter', 'Omkrets', 'Perimeter'],
  ['mod.prop.vertex', 'Hörn', 'Vertex'],
  ['mod.prop.addVertex', 'Lägg till hörn efter', 'Add vertex after'],
  ['mod.prop.removeVertex', 'Ta bort hörn', 'Remove vertex'],
  ['mod.prop.sizeFromDefinition', 'Måtten följer komponenttypen. Ändra här eller dra i handtagen för att ge just denna komponent egna mått.', 'The size follows the component type. Edit here or drag the handles to give this component its own size.'],
  ['mod.prop.sizeOverridden', 'Egna mått för denna komponent.', 'This component has its own size.'],
  ['mod.prop.sizeReset', 'Återställ till typens mått', 'Reset to type size'],
  ['mod.room.err.tooFew', 'Ett rum måste ha minst 3 hörn.', 'A room needs at least 3 vertices.'],
  ['mod.room.err.selfIntersecting', 'Ändringen ger ett självkorsande eller tomt rum och avvisades.', 'The change would make the room self-intersecting or empty and was rejected.'],

  // History labels
  ['cmd.mod.rotate', 'Rotera {n} objekt {deg}°', 'Rotate {n} object(s) {deg}°'],
  ['cmd.mod.copy', 'Kopiera {n} objekt', 'Copy {n} object(s)'],
  ['cmd.mod.mirror', 'Spegla objekt', 'Mirror objects'],
  ['cmd.mod.mirrorCopy', 'Spegla objekt (kopia)', 'Mirror objects (copy)'],
  ['cmd.mod.offset', 'Förskjut', 'Offset'],
  ['cmd.mod.trim', 'Trimma vägg', 'Trim wall'],
  ['cmd.mod.extend', 'Förläng vägg', 'Extend wall'],
  ['cmd.mod.align', 'Justera {n} objekt', 'Align {n} object(s)'],
  ['cmd.mod.distribute', 'Fördela {n} objekt', 'Distribute {n} object(s)'],
  ['cmd.mod.resize', 'Ändra storlek', 'Resize'],
  ['cmd.mod.group', 'Gruppera', 'Group'],
  ['cmd.mod.ungroup', 'Dela upp grupp', 'Ungroup'],
];

const bundle: LocaleBundle = { sv: {}, en: {} };
for (const [k, sv, en] of rows) {
  bundle.sv[k] = sv;
  bundle.en[k] = en;
}
export default bundle;
