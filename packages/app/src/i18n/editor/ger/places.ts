import type { EditorMessages } from '../eng/index.js';

/** `one` für die Zahl 1, `many` für jede andere; Deutsch hat kein `few`. */
const counted = (one: string, many: string) => ({ one, few: many, many });

export const places = {
  intro: {
    title: 'Orte',
    text: 'Punkte, Gebiete und Quadrate sind benannte Orte der Karte, auf die Regeln verweisen. Wähle einen aus der Liste oder füge einen neuen hinzu: Du wählst ihn auf der Karte und benennst ihn.',
  },
  sections: {
    point: { title: 'Punkte', none: 'Die Karte hat noch keine Punkte.' },
    area: { title: 'Gebiete', none: 'Die Karte hat noch keine Gebiete.' },
    square: { title: 'Quadrate', none: 'Die Karte hat noch keine Quadrate.' },
  },
  addTips: {
    point: 'Klicke auf der Karte die Stelle des Punkts an und benenne ihn dann.',
    area: 'Klicke auf der Karte die Mitte des Gebiets an und ziehe, um die Reichweite festzulegen; dann benennst du es.',
    square:
      'Klicke auf der Karte die Mitte des Quadrats an und ziehe, um die halbe Seite festzulegen; dann benennst du es.',
  },
  addMenu: {
    point: {
      name: 'Point',
      hint: 'One node: a rule places, sends or turns the view there.',
    },
    area: {
      name: 'Area',
      hint: 'A circle round a centre: a rule checks who stands in it, or uncovers it.',
    },
    square: {
      name: 'Square',
      hint: 'A square round a centre: a rule changes the weather in it.',
    },
  },
  unnamed: { point: 'Punkt ohne Namen', area: 'Gebiet ohne Namen', square: 'Quadrat ohne Namen' },
  usedIn: { one: 'in Regel {rule}', more: 'in Regel {rule} und weiteren' },
  names: { point: 'Name des Punkts', area: 'Name des Gebiets', square: 'Name des Quadrats' },
  offMap: '{where}, außerhalb der Karte',
  about: 'Den Namen sieht nur der Autor: So nennen die Sätze der Regeln diesen Ort.',
  leads: {
    point:
      'Ein Punkt ist ein Knoten der Karte. Eine Regel setzt dort Leute, Gebäude oder Kisten ab, schickt Leute dorthin oder bewegt die Ansicht des Spielers dorthin.',
    area: 'Ein Gebiet ist eine Mitte und eine Reichweite: jedes Hexfeld, das nicht weiter von der Mitte entfernt ist als die Reichweite, den Rand eingeschlossen. Eine Regel prüft, wer darin steht, oder deckt es auf.',
    square:
      'Ein Quadrat ist eine Mitte und eine halbe Seite: so viele Knoten von der Mitte in jede Richtung. Eine Regel ändert darin das Wetter.',
  },
  offMapWarning:
    'Dieser Ort liegt außerhalb der Karte, also finden die Regeln darin nichts. Gib die Position ein oder wähle ihn neu auf der Karte.',
  sizes: { area: 'Reichweite', square: 'Halbe Seite' },
  sizeTip:
    'From 0. A rule reaches the hexes no farther than the size; a computer plan’s condition and a tint reach a little less.',
  wholeMap: 'Whole map',
  wholeMapValue: 'whole map',
  wholeMapTip:
    'The place reaches every hex of the map wherever its centre lies. Switched off, it gets back the size it had.',
  centreOnly:
    'A range of 0 holds the centre hex alone in a rule, and nothing in a computer plan’s condition. Careful: "reveal area" reveals the whole map for such an area.',
  repick: 'Neu auf der Karte wählen',
  repickBanners: {
    point: 'Wähle auf der Karte die neue Stelle des Punkts {name}',
    area: 'Wähle auf der Karte die neue Mitte des Gebiets {name}',
    square: 'Wähle auf der Karte die neue Mitte des Quadrats {name}',
  },
  repickTips: {
    point: 'Klicke die neue Stelle an. Die Regeln, die diesen Punkt verwenden, folgen ihm.',
    area: 'Klicke die neue Mitte an oder ziehe von ihr aus, um auch die Reichweite festzulegen. Die Regeln, die dieses Gebiet verwenden, folgen ihm.',
    square:
      'Klicke die neue Mitte an oder ziehe von ihr aus, um auch die halbe Seite festzulegen. Die Regeln, die dieses Quadrat verwenden, folgen ihm.',
  },
  usedBy: 'Von Regeln verwendet',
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
