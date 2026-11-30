import type { EditorMessages } from '../eng/index.js';

const forms = (one: string, few: string, many: string) => ({ one, few, many });

/** Die Wörter von „Porównanie startów“ in der Stufe Gracze. */
export const compareWords = {
  open: 'Starts vergleichen',
  title: 'Starts vergleichen',
  subtitle: 'Womit jeder Spieler beginnt und was im Umkreis von {radius} Hexfeldern um seinen Start liegt.',
  back: 'Zurück zur Spielerliste',
  radius: 'Radius der Umgebung in Hexfeldern',
  rest: 'Plätze, die kein Mensch übernehmen kann',
  empty: 'Es gibt noch keine Spieler zum Vergleichen.',
  player: 'Spieler',
  columns: {
    people: 'Leute',
    buildings: 'Gebäude',
    goods: 'Vorräte',
    room: 'Platz zum Bauen',
    trees: 'Bäume',
    stone: 'Stein',
    deposits: 'Vorkommen',
    fish: 'Fische',
    rival: 'Zum nächsten Gegner',
  },
  tips: {
    people: 'Alle Leute, die der Spieler auf der Karte hat.',
    buildings: 'Alle Gebäude, die der Spieler auf der Karte hat, das Hauptquartier eingeschlossen.',
    goods:
      'Die Waren in den Gebäuden, Karren und Schiffen des Starts; bei einem Spieler ohne Hauptquartier in all seinen Gebäuden, Karren und Schiffen.',
    room: 'Das Gelände um den Start, auf dem jetzt ein Gebäude stehen kann. Bäume, Felsen und Gebäude belegen es.',
    trees:
      'Bäume um den Start, die ein Holzfäller für Holz fällt. Sträucher, Pilze, Kräuter und Weizen zählen nicht.',
    stone: 'Wie viel Stein die Felsen um den Start liefern.',
    deposits:
      'Wie viel Eisen, Gold und Lehm die Vorkommen um den Start haben. Jede Ware wird für sich verglichen: das Zeichen sagt, wovon ein Spieler am wenigsten oder gar nichts hat.',
    fish: 'Wie viele Fische die Schwärme um den Start haben.',
    rival:
      'Schritte zu Fuß zum nächsten Gegner, um Wasser und Hindernisse herum. Als Gegner zählt ein Feind (bis zu seinem Hauptquartier, ohne eines bis zu seinem nächsten Gebäude oder Menschen) oder ein neutraler Spieler mit Hauptquartier (bis dorthin); nie ein Verbündeter.',
  },
  room: forms('{count} Feld', '{count} Felder', '{count} Felder'),
  hexes: forms('{count} Hexfeld', '{count} Hexfelder', '{count} Hexfelder'),
  rival: 'Gegner: {player}',
  noRival: 'kein Gegner',
  noRoute: 'zu Fuß nicht erreichbar',
  straight: '{hexes} Luftlinie, Gegner: {player}',
  goodsJoiner: ' · ',
  good: '{good} {units}',
  goodMissing: '{good}: fehlt',
  goodLowest: '{good}: am wenigsten',
  lowest: 'am wenigsten',
  nearest: 'am nächsten',
  closed: 'Geschlossen: nicht im Spiel.',
  noStart: 'Ohne Start.',
  place: 'Start setzen',
  pick: 'Diesen Start auf der Karte zeigen',
  position: '{hx}, {hy}',
  unitsPosition: 'Start ohne Hauptquartier, {hx}, {hy}',
  note: 'Das Warnzeichen markiert den niedrigsten Wert einer Spalte nur, wenn er unter {share} des mittleren Werts der Spalte liegt (die Hälfte der Spieler hat mehr, die Hälfte weniger). Verglichen werden nur die Plätze, die ein Mensch übernehmen kann; die übrigen bekommen Zahlen ohne Zeichen, und wo kein Mensch einen Platz übernehmen kann, werden alle Plätze verglichen. Ein Rivale ist ein Feind oder ein neutraler Spieler mit Hauptquartier, auch einer ohne gespeichertes Verhältnis; nie ein Verbündeter. Das ist ein Hinweis, kein Fehler: Eine ungleiche Karte kann gewollt sein.',
} as const satisfies EditorMessages['players']['compare'];
