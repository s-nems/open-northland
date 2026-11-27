import type { EditorMessages } from '../eng/index.js';

/** `one` für die Zahl 1, `many` für jede andere; Deutsch hat kein `few`. */
const counted = (one: string, many: string) => ({ one, few: many, many });

export const ending = {
  waiting: 'wartet auf Spieler',
  more: 'Einzelheiten',
  less: 'Einklappen',
  noWin: 'Keine Regel gibt einen Sieg. Das Spiel lädt die Karte trotzdem.',
  detail: {
    lastStanding:
      'Es gewinnt der letzte Spieler oder das letzte Team auf der Karte. Darüber wacht das Spiel selbst, der Editor schreibt also nichts.',
    rivals: '{human} gewinnt, sobald diese ausgeschieden sind: {rivals}.',
    otherHumans:
      'Nur {human} gewinnt. Die übrigen von Menschen gesteuerten Spieler zählen als Rivalen: {others}.',
    goodsRow:
      'Wer zuerst {amount} × {good} sammelt, gewinnt. Das ist eine Zeile der Zieltabelle der Karte, keine Regel.',
    goodsRule: '{human} gewinnt, sobald er {amount} × {good} gesammelt hat.',
    peopleRow: 'Wer zuerst {people} hat, gewinnt. Das ist eine Zeile der Zieltabelle der Karte, keine Regel.',
    peopleRule: '{human} gewinnt, sobald er {people} hat.',
    timeWon: 'Nach {time} Spielzeit gewinnt {human}.',
    timeLost: 'Nach {time} Spielzeit verliert {human}, und alle Regeln schalten sich aus.',
    ownRules: 'Über den Ausgang entscheiden deine Regeln mit den Wirkungen „gewinnt“ und „verliert“.',
    written: 'Der Editor hat das als gewöhnliche Regel im Ordner {folder} geschrieben.',
    edited: 'Du hast die Regeln im Ordner {folder} geändert, nachdem der Editor sie geschrieben hat.',
    editedRows:
      'Du hast die Zeilen der Zieltabelle, die das Spiel beenden, geändert, nachdem der Editor sie geschrieben hat.',
    waits:
      'Füge zuerst Spieler hinzu: einen, den ein Mensch steuert, und einen Rivalen. Der Editor schreibt die Regel „{choice}“, sobald sie auf der Karte sind.',
    openPlayers: 'Etappe Spieler öffnen',
  },
  inhabitants: counted('{count} Einwohner', '{count} Einwohner'),
  soldiers: counted('{count} Soldaten', '{count} Soldaten'),
  fields: {
    amount: 'Wie viele',
    good: 'Wovon',
    people: 'Wen',
    inhabitants: 'Einwohner',
    soldiers: 'Soldaten',
    time: 'Nach',
    outcome: 'Dann',
    won: 'gewinnt er',
    lost: 'verliert er',
  },
  ask: {
    title: 'Was soll mit den Regeln im Ordner {folder} geschehen?',
    rowsTitle: 'Was soll mit den geänderten Zeilen der Zieltabelle geschehen?',
    text: 'Der Editor hat sie für das Spielende geschrieben, und du hast sie danach geändert. Du kannst sie als eigene Regeln behalten: Sie bleiben und wirken neben dem neuen Ende weiter. Oder du löschst sie mit dem alten Ende. Rückgängig (Strg + Z) stellt alles wieder her.',
    keep: 'Als meine Regeln behalten',
    remove: 'Diese Regeln löschen',
    cancel: 'Abbrechen',
  },
  removed: 'Der Ordner {folder} ist mit dem vorigen Spielende verschwunden.',
  emptied: counted(
    '{count} Zeile einer anderen Regel, die ihn nannte, ist jetzt leer.',
    '{count} Zeilen anderer Regeln, die ihn nannten, sind jetzt leer.',
  ),
  rowsRemoved: counted(
    '{count} Zeile ist aus der Zieltabelle verschwunden.',
    '{count} Zeilen sind aus der Zieltabelle verschwunden.',
  ),
  pending:
    'Die Karte hat jetzt ihre Spieler, also hat der Editor die Regel des Spielendes in den Ordner {folder} geschrieben.',
  pendingAgain:
    'Die Spieler auf der Karte haben sich geändert, also hat der Editor die Regel des Spielendes neu geschrieben.',
} as const satisfies EditorMessages['rules']['ending'];
