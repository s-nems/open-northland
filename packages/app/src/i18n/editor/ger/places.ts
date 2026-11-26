import type { EditorMessages } from '../eng/index.js';

/** `one` für die Zahl 1, `many` für jede andere; Deutsch hat kein `few`. */
const counted = (one: string, many: string) => ({ one, few: many, many });

export const places = {
  intro: {
    title: 'Orte',
    text: 'Punkte, Gebiete und Quadrate sind benannte Orte der Karte, auf die Regeln zeigen. Wähle einen aus der Liste oder füge einen neuen hinzu: Du zeigst ihn auf der Karte und benennst ihn.',
  },
  sections: {
    point: { title: 'Punkte', label: 'Punkte der Karte', none: 'Die Karte hat noch keine Punkte.' },
    area: { title: 'Gebiete', label: 'Gebiete der Karte', none: 'Die Karte hat noch keine Gebiete.' },
    square: { title: 'Quadrate', label: 'Quadrate der Karte', none: 'Die Karte hat noch keine Quadrate.' },
  },
  addTips: {
    point: 'Klicke auf der Karte die Stelle des Punkts an und benenne ihn dann.',
    area: 'Klicke auf der Karte die Mitte des Gebiets an und ziehe, um die Reichweite festzulegen; dann benennst du es.',
    square:
      'Klicke auf der Karte die Mitte des Quadrats an und ziehe, um die halbe Seite festzulegen; dann benennst du es.',
  },
  unnamed: { point: 'Punkt ohne Namen', area: 'Gebiet ohne Namen', square: 'Quadrat ohne Namen' },
  names: { point: 'Name des Punkts', area: 'Name des Gebiets', square: 'Name des Quadrats' },
  where: {
    point: 'x {x}, y {y}',
    area: 'x {x}, y {y}, Reichweite {range}',
    square: 'x {x}, y {y}, halbe Seite {half}',
  },
  offMap: '{where}, außerhalb der Karte',
  about: 'Den Namen sieht nur der Autor: So nennen die Sätze der Regeln diesen Ort.',
  leads: {
    point:
      'Ein Punkt ist ein Knoten der Karte. Eine Regel setzt dort Leute, Gebäude oder Truhen ab, schickt Leute dorthin oder bewegt die Ansicht des Spielers dorthin.',
    area: 'Ein Gebiet ist eine Mitte und eine Reichweite: jedes Hexfeld, das nicht weiter von der Mitte entfernt ist als die Reichweite, den Rand eingeschlossen. Eine Regel prüft, wer darin steht, oder deckt es auf.',
    square:
      'Ein Quadrat ist eine Mitte und eine halbe Seite: so viele Knoten von der Mitte in jede Richtung. Eine Regel ändert darin das Wetter.',
  },
  offMapWarning:
    'Dieser Ort liegt außerhalb der Karte, also finden die Regeln darin nichts. Gib die Position ein oder zeige ihn neu auf der Karte.',
  sizes: { area: 'Reichweite', square: 'Halbe Seite' },
  repick: 'Neu auf der Karte zeigen',
  repickBanners: {
    point: 'Zeige auf der Karte die neue Stelle des Punkts {name}',
    area: 'Zeige auf der Karte die neue Mitte des Gebiets {name}',
    square: 'Zeige auf der Karte die neue Mitte des Quadrats {name}',
  },
  repickTips: {
    point: 'Klicke die neue Stelle an. Die Regeln, die diesen Punkt verwenden, folgen ihm.',
    area: 'Klicke die neue Mitte an oder ziehe von ihr aus, um auch die Reichweite festzulegen. Die Regeln, die dieses Gebiet verwenden, folgen ihm.',
    square:
      'Klicke die neue Mitte an oder ziehe von ihr aus, um auch die halbe Seite festzulegen. Die Regeln, die dieses Quadrat verwenden, folgen ihm.',
  },
  usedBy: 'Verwendet in Regeln',
  unused: {
    point: 'Keine Regel verwendet diesen Punkt.',
    area: 'Keine Regel verwendet dieses Gebiet.',
    square: 'Keine Regel verwendet dieses Quadrat.',
  },
  computer: 'Auch ein Computerplan verwendet ihn: {seats}.',
  deleting: {
    titles: {
      point: 'Punkt {name} löschen?',
      area: 'Gebiet {name} löschen?',
      square: 'Quadrat {name} löschen?',
    },
    confirms: { point: 'Punkt löschen', area: 'Gebiet löschen', square: 'Quadrat löschen' },
    deleted: {
      point: 'Punkt {name} gelöscht.',
      area: 'Gebiet {name} gelöscht.',
      square: 'Quadrat {name} gelöscht.',
    },
    lines: counted('In {count} Zeile der Regeln verwendet.', 'In {count} Zeilen der Regeln verwendet.'),
    computer: 'Der Computerplan ({seats}) verliert diesen Ort: Sein Feld bleibt leer.',
  },
} as const satisfies EditorMessages['rules']['places'];
