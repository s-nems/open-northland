import type { EditorMessages } from '../eng/index.js';

export const things = {
  search: 'Suchen',
  searchLabel: 'In der Liste suchen',
  searchTip:
    'Sucht in den Namen und in dem, was eine Zeile unter dem Namen sagt: wo es liegt, wie viele die Karte hat, seine Nummer.',
  noMatch: 'Nichts passt zur Suche.',
  noRules: 'keine Regeln',
  nameEmpty: 'Der Name darf nicht leer sein.',
  delete: 'Löschen',
  showUsers: 'Diese Regeln in der Liste zeigen ({count})',
  roles: { conditions: 'In Bedingungen', actions: 'In Aktionen' },
  computerSeat: 'Spieler {seat}',
  computerLater: 'Den Plan eines Computers änderst du in der Stufe Spieler, die noch im Bau ist.',
  deleting: {
    keep: 'In diesen Zeilen bleibt ein leeres Feld: Die Karte startet nicht, bis du es füllst.',
    cancel: 'Abbrechen',
  },
} as const satisfies EditorMessages['rules']['things'];
