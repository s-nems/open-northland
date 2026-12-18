import type { EditorMessages } from '../eng/index.js';
import { plural } from '../plural.js';

export const ending = {
  waiting: 'wartet auf Spieler',
  unwritten: 'nicht geschrieben',
  byRules: 'die Regeln der Karte entscheiden',
  byLastStanding: 'bis zum Letzten auf der Karte',
  more: 'Einzelheiten',
  less: 'Einklappen',
  noWin: 'Keine Regel gibt einen Sieg. Das Spiel lädt die Karte trotzdem.',
  detail: {
    lastStanding:
      'Es gewinnt der letzte Spieler oder das letzte Team auf der Karte. Darüber wacht das Spiel selbst, der Editor schreibt also nichts.',
    rivals: '{human} gewinnt, sobald diese ausgeschieden sind: {rivals}.',
    otherHumans:
      'Nur {human} gewinnt. Die übrigen von Menschen gesteuerten Spieler zählen als Gegner: {others}.',
    goodsRow:
      'Wer zuerst {goods} sammelt, gewinnt. Das ist eine Zeile der Zieltabelle der Karte, keine Regel.',
    goodsRule: '{human} gewinnt, sobald er {goods} gesammelt hat.',
    goodsItem: '{amount} × {good}',
    peopleRow: 'Wer zuerst {people} hat, gewinnt. Das ist eine Zeile der Zieltabelle der Karte, keine Regel.',
    peopleRule: '{human} gewinnt, sobald er {people} hat.',
    timeWon: 'Nach {time} Spielzeit gewinnt {human}.',
    timeLost: 'Nach {time} Spielzeit verliert {human}, und alle Regeln schalten sich aus.',
    ownRules: 'Über den Ausgang entscheiden deine Regeln mit den Aktionen „gewinnt“ und „verliert“.',
    written: 'Der Editor hat das als gewöhnliche Regel im Ordner {folder} geschrieben.',
    writtenRules: 'Der Editor hat das als gewöhnliche Regeln im Ordner {folder} geschrieben.',
    edited:
      'Die Regeln im Ordner {folder} weichen von dem ab, was der Editor jetzt für die Spieler auf der Karte schreibt: Du hast sie geändert, oder die Spieler haben sich geändert.',
    editedRows:
      'Du hast die Zeilen der Zieltabelle, die das Spiel beenden, geändert, nachdem der Editor sie geschrieben hat.',
    waits:
      'Füge zuerst Spieler hinzu: einen, den ein Mensch steuert, und seinen Gegner. Der Editor schreibt die Regel „{choice}“, sobald sie auf der Karte sind.',
    openPlayers: 'Arbeitsschritt Spieler öffnen',
    verdictRules:
      'Regeln dieser Karte verkünden einen Sieg, also fügt das Spiel seine eigene Regel „Letzter auf der Karte“ nicht hinzu: Diese Regeln entscheiden.',
    noVerdictRules:
      'Keine Regel verkündet einen Sieg und keine Zeile der Zieltabelle zählt Waren oder Leute, also beendet das Spiel die Partie mit seiner Regel „Letzter auf der Karte“.',
    allies: 'Wer zu Beginn mit {human} befreundet ist, muss nicht ausscheiden: {allies}.',
    unwritten:
      'Die Regel dieses Spielendes ist nicht geschrieben: Du hast das Schreiben des Editors rückgängig gemacht.',
    write: 'Regel schreiben',
    mainBuildingSkirmish:
      'Ein Spieler verliert, sobald sein Hauptgebäude fällt. Es gewinnt der letzte Spieler oder das letzte Team auf der Karte.',
    mainBuildingLoses: '{human} verliert, sobald sein Hauptgebäude fällt.',
    mainBuildingWins: '{human} gewinnt, sobald die Hauptgebäude dieser Rivalen fallen: {rivals}.',
    withoutBuilding: 'Ohne Hauptgebäude: {seats}.',
    mainBuildingNoWin: 'Kein Rivale hat ein Hauptgebäude, also bringt dieses Ende keinen Sieg.',
  },
  inhabitants: plural('{count} Einwohner', '{count} Einwohner'),
  soldiers: plural('{count} Soldaten', '{count} Soldaten'),
  fields: {
    amount: 'Wie viele',
    goods: 'Waren, alle zugleich',
    addGood: 'Ware hinzufügen…',
    removeGood: 'Entfernen: {name}',
    people: 'Wen',
    inhabitants: 'Einwohner',
    soldiers: 'Soldaten',
    time: 'Nach',
    outcome: 'Dann',
    won: 'gewinnt er',
    lost: 'verliert er',
    buildings: 'Hauptgebäude jedes Spielers',
    noBuilding: 'keines',
    building: '{house} bei {x}, {y}: {seat}',
    pick: 'Gebäude auf der Karte wählen',
    pickMouse: 'wählt das Gebäude',
    pickTip:
      'Das Gebäude eines beliebigen Spielers: Spieler mit einem gemeinsamen Gebäude verlieren zusammen.',
    banner: 'Klicke auf der Karte das Hauptgebäude für {seat} an',
    notBuilding: 'Dort steht kein Gebäude. Klicke ein Gebäude an oder drücke Esc.',
    group: 'Hauptgebäude: {seat}',
  },
  ask: {
    title: 'Was soll mit den Regeln im Ordner {folder} geschehen?',
    rowsTitle: 'Was soll mit den geänderten Zeilen der Zieltabelle geschehen?',
    text: 'Die Regeln darin weichen von dem ab, was der Editor jetzt für die Spieler auf der Karte schreibt: Du hast sie geändert, oder die Spieler haben sich geändert. Du kannst sie als eigene Regeln behalten: Sie bleiben und wirken neben dem neuen Ende weiter. Oder du löschst sie mit dem alten Ende. Rückgängig (Strg + Z) stellt alles wieder her.',
    keep: 'Als meine Regeln behalten',
    remove: 'Diese Regeln löschen',
    cancel: 'Abbrechen',
  },
  removed: 'Der Ordner {folder} ist mit dem vorigen Spielende verschwunden.',
  emptied: plural(
    '{count} Zeile einer anderen Regel, die ihn nannte, ist jetzt leer.',
    '{count} Zeilen anderer Regeln, die ihn nannten, sind jetzt leer.',
  ),
  emptiedRules: plural(
    '{count} Zeile einer anderen Regel nannte eine Regel, die das Spielende nicht mehr schreibt, und ist jetzt leer.',
    '{count} Zeilen anderer Regeln nannten Regeln, die das Spielende nicht mehr schreibt, und sind jetzt leer.',
  ),
  rowsRemoved: plural(
    '{count} Zeile ist aus der Zieltabelle verschwunden.',
    '{count} Zeilen sind aus der Zieltabelle verschwunden.',
  ),
  pending:
    'Die Karte hat jetzt ihre Spieler, also hat der Editor die Regel des Spielendes in den Ordner {folder} geschrieben.',
  pendingAgain:
    'Die Spieler auf der Karte haben sich geändert, also hat der Editor die Regel des Spielendes neu geschrieben.',
  pendingAgainBuildings:
    'Die Spieler oder ihre Hauptgebäude haben sich geändert, also hat der Editor die Regeln des Spielendes neu geschrieben.',
  groupsFull:
    'Die Karte hat schon so viele Gruppen, wie sie fassen kann, also bekommt ein Hauptgebäude keine eigene Gruppe.',
  moved: plural(
    '{count} Gebäude hat seine Gruppe verlassen und steht nun in einer eigenen, über die das Spielende wacht.',
    '{count} Gebäude haben ihre Gruppen verlassen und stehen nun in eigenen, über die das Spielende wacht.',
  ),
} as const satisfies EditorMessages['rules']['ending'];
