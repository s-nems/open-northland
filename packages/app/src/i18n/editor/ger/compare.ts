import type { EditorMessages } from '../eng/index.js';

const forms = (one: string, few: string, many: string) => ({ one, few, many });

/** Die Wörter von „Porównanie startów“ in der Stufe Gracze (UI.md "Porównanie startów"). */
export const compareWords = {
  open: 'Starts vergleichen',
  title: 'Starts vergleichen',
  subtitle: 'Womit jeder Spieler beginnt und was im Umkreis von {radius} Hexfeldern um seinen Start liegt.',
  back: 'Zurück zur Spielerliste',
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
    room: 'Der Boden um den Start, auf dem jetzt ein Gebäude stehen kann. Bäume, Felsen und Gebäude belegen ihn.',
    trees:
      'Bäume um den Start, die ein Holzfäller für Holz fällt. Sträucher, Pilze, Kräuter und Weizen zählen nicht.',
    stone: 'Wie viel Stein die Felsen um den Start liefern.',
    deposits:
      'Wie viel Eisen, Gold und Lehm die Vorkommen um den Start haben. Jede Ware wird für sich verglichen: das Zeichen sagt, wovon ein Spieler am wenigsten oder gar nichts hat.',
    fish: 'Wie viele Fische die Schwärme um den Start haben.',
    rival:
      'Schritte zu Fuß zum nächsten Rivalen, um Wasser und Hindernisse herum. Rivale ist ein Feind (bis zu seinem Hauptquartier, ohne eines bis zu seinem nächsten Gebäude oder Menschen) oder ein neutraler Spieler mit Hauptquartier (bis dorthin); nie ein Verbündeter.',
  },
  room: forms('{count} Feld', '{count} Felder', '{count} Felder'),
  hexes: forms('{count} Hexfeld', '{count} Hexfelder', '{count} Hexfelder'),
  rival: 'zu {player}',
  noRival: 'kein Gegner',
  noRoute: 'zu Fuß nicht erreichbar',
  straight: '{hexes} Luftlinie zu {player}',
  goodsJoiner: ' · ',
  good: '{good} {units}',
  goodMissing: '{good}: keins',
  goodLowest: '{good}: am wenigsten',
  lowest: 'am wenigsten',
  nearest: 'am nächsten',
  closed: 'Geschlossen: nicht im Spiel.',
  noStart: 'Kein Startplatz.',
  place: 'Start setzen',
  pick: 'Diesen Start auf der Karte zeigen',
  position: '{hx}, {hy}',
  unitsPosition: 'Start ohne Hauptquartier, {hx}, {hy}',
  note: 'Das Warnzeichen steht beim kleinsten Wert einer Spalte nur, wenn er unter {share} des mittleren Werts der Spalte liegt (die Hälfte der Spieler hat mehr, die Hälfte weniger). Rivale ist ein Feind oder ein neutraler Spieler mit Hauptquartier, auch ohne gespeicherte Beziehung; nie ein Verbündeter. Das ist ein Hinweis, kein Fehler: eine ungleiche Karte kann gewollt sein.',
} as const satisfies EditorMessages['players']['compare'];
