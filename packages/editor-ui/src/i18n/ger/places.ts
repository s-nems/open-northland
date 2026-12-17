import type { EditorMessages } from '../eng/index.js';
import { plural } from '../plural.js';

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
      name: 'Punkt',
      hint: 'Ein Hexfeld: Eine Regel setzt dort etwas, schickt Leute dorthin oder bewegt die Ansicht dorthin.',
    },
    area: {
      name: 'Gebiet',
      hint: 'Ein Kreis um einen Mittelpunkt: Eine Regel prüft, wer darin steht, oder deckt ihn auf.',
    },
    square: {
      name: 'Quadrat',
      hint: 'Ein Quadrat um einen Mittelpunkt: Eine Regel ändert darin das Wetter.',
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
    'Ab 0. Eine Regel erreicht die Hexfelder nicht weiter als die Größe; die Bedingung eines Computerplans und eine Tönung reichen etwas weniger weit.',
  wholeMap: 'Ganze Karte',
  wholeMapValue: 'ganze Karte',
  wholeMapTip:
    'Der Ort erreicht jedes Hexfeld der Karte, wo auch immer sein Mittelpunkt liegt. Ausgeschaltet bekommt er seine frühere Größe zurück.',
  centreOnly:
    'Eine Reichweite von 0 umfasst in einer Regel nur das mittlere Hexfeld und in der Bedingung eines Computerplans nichts. Vorsicht: „decke das Gebiet auf“ deckt bei einem solchen Gebiet die ganze Karte auf.',
  repick: 'Neu auf der Karte wählen',
  seatNodes: {
    title: 'Orte der Spieler',
    asPlace: 'wo der Ort steht',
    at: '{x}, {y}',
    pick: 'Auf der Karte wählen',
    clear: 'Wie der Ort',
    banner: 'Wähle auf der Karte den Ort von {seat}',
    tip: 'Klicke, wo der Ort dieses Spielers stehen soll. Die Orte der anderen bleiben, wo sie sind.',
  },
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
  follows: {
    label: 'Folgt einer Gruppe',
    none: 'bleibt stehen',
    on: 'Der Ort ist immer dort, wo das am längsten auf der Karte stehende Mitglied dieser Gruppe ist. Ist niemand aus ihr auf der Karte, tut eine Wirkung nichts und eine Bedingung gilt nicht.',
    off: 'Wähle eine Gruppe, damit der Ort mit ihr wandert.',
    taken:
      'Eine Regel verlegt diesen Ort oder ein Computerplan nutzt ihn, also kann er keiner Gruppe folgen.',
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
    lines: plural('In {count} Zeile der Regeln verwendet.', 'In {count} Zeilen der Regeln verwendet.'),
    computer: 'Der Computerplan ({seats}) verliert diesen Ort: Sein Feld bleibt leer.',
  },
} as const satisfies EditorMessages['rules']['places'];
