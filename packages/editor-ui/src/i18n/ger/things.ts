import type { EditorMessages } from '../eng/index.js';

export const things = {
  search: 'Suchen',
  searchLabel: 'In der Liste suchen',
  searchTip:
    'Sucht in den Namen und in dem, was eine Zeile unter dem Namen sagt: wo es liegt, wie viele die Karte hat, seine Nummer.',
  add: 'Hinzufügen',
  addTip: 'Wählen, was hinzukommt',
  noMatch: 'Nichts passt zur Suche.',
  noRules: 'keine Regeln',
  nameEmpty: 'Der Name darf nicht leer sein.',
  delete: 'Löschen',
  showUsers: 'In der Liste zeigen ({count})',
  explain: 'Erklärung: {name}',
  explainThing: 'Was ist das?',
  perSeat: 'Jeder Spieler hat ein eigenes',
  perSeatTip:
    'Jeder Spieler hat ein eigenes Exemplar. Eine für Spieler wiederholte Regel liest und ändert das ihres Spielers',
  perSeatOption: 'Ein Zähler, dessen Startwert der Spieler vor dem Spiel wählt, ist einer für alle',
  roles: { conditions: 'In Bedingungen', actions: 'In Aktionen' },
  deleting: {
    keep: 'In diesen Zeilen bleibt eine Angabe leer: Die Karte startet nicht, bis du sie ergänzt.',
    cancel: 'Abbrechen',
  },
} as const satisfies EditorMessages['rules']['things'];
