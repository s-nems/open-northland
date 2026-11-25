import type { EditorMessages } from '../eng/index.js';

export const shell = {
  title: 'Karteneditor',
  underConstruction: 'Der Editor ist noch im Bau. Hier lässt sich noch keine Karte ändern.',
  firstScreen:
    'Hier erscheint der erste Bildschirm: eine leere Karte oder die Kopie einer Karte aus dem Spiel.',
  mapUnavailable: 'Die Karte „{map}“ ließ sich nicht öffnen.',
  mapUnavailableReason: 'Die Karte fehlt oder ist beschädigt.',
  stages: 'Arbeitsschritte: {stages}',
  position: 'Position: {x}, {y} (Hexfelder)',
  positionOffMap: 'Position: außerhalb der Karte',
  positionNone: 'Position: -',
  positionTip:
    'Position des Mauszeigers in Hexfeldern, wie die Regeln sie zählen. Ein Feld sind zwei Hexfelder.',
  loadingTip:
    'Die Karte verschiebst du mit der mittleren Maustaste oder mit Leertaste und linker Maustaste. Das Mausrad zoomt dort, wo der Mauszeiger steht.',
} as const satisfies EditorMessages['shell'];
