import type { LocaleBundle } from '../index';

/** Command history labels. Commands carry a `labelKey`; the History tab translates it. */
const rows: Array<[string, string, string]> = [
  ['cmd.alt.add', 'Nytt alternativ {name}', 'New alternative {name}'],
  ['cmd.alt.rename', 'Byt namn på alternativ till {name}', 'Rename alternative to {name}'],
  ['cmd.alt.delete', 'Ta bort alternativ', 'Delete alternative'],
  ['cmd.alt.assign', 'Ändra ingår i alternativ', 'Change alternative membership'],
  ['cmd.add.room', 'Lägg till rum', 'Add room'],
  ['cmd.addDefinition', 'Lägg till komponenttyp {name}', 'Add component type {name}'],
  ['cmd.add.wall', 'Lägg till vägg', 'Add wall'],
  ['cmd.add.opening', 'Lägg till öppning', 'Add opening'],
  ['cmd.add.obstacle', 'Lägg till hinder', 'Add obstacle'],
  ['cmd.add.component', 'Lägg till komponent', 'Add component'],
  ['cmd.add.route', 'Lägg till ledning', 'Add route'],
  ['cmd.add.dimension', 'Lägg till mått', 'Add dimension'],
  ['cmd.add.reference-image', 'Lägg till referensbild', 'Add reference image'],
  ['cmd.add.many', 'Lägg till {n} objekt', 'Add {n} objects'],
  ['cmd.delete.one', 'Ta bort 1 objekt', 'Delete 1 object'],
  ['cmd.delete.many', 'Ta bort {n} objekt', 'Delete {n} objects'],
  ['cmd.duplicate', 'Duplicera {n} objekt', 'Duplicate {n} objects'],
  ['cmd.move.one', 'Flytta 1 objekt', 'Move 1 object'],
  ['cmd.move.many', 'Flytta {n} objekt', 'Move {n} objects'],
  ['cmd.editProps', 'Redigera egenskaper', 'Edit properties'],
  ['cmd.lock', 'Lås', 'Lock'],
  ['cmd.unlock', 'Lås upp', 'Unlock'],
  ['cmd.hide', 'Dölj', 'Hide'],
  ['cmd.show', 'Visa', 'Show'],
  ['cmd.renameProject', 'Byt projektnamn', 'Rename project'],
  ['cmd.setAlternative', 'Byt alternativ', 'Switch alternative'],
  ['cmd.editEngineering', 'Ändra energi- och ekonomiindata', 'Edit engineering inputs'],
  ['cmd.layer.show', 'Visa lager', 'Show layer'],
  ['cmd.layer.hide', 'Dölj lager', 'Hide layer'],
  ['cmd.layer.lock', 'Lås lager', 'Lock layer'],
  ['cmd.layer.unlock', 'Lås upp lager', 'Unlock layer'],
];

const bundle: LocaleBundle = { sv: {}, en: {} };
for (const [k, sv, en] of rows) {
  bundle.sv[k] = sv;
  bundle.en[k] = en;
}
export default bundle;
