import type { EditorMessages } from '../eng/index.js';

export const shell = {
  title: 'Karteneditor',
  underConstruction: 'Der Editor ist noch im Bau. Hier lässt sich noch keine Karte ändern.',
  firstScreen:
    'Hier erscheint der erste Bildschirm: eine leere Karte oder die Kopie einer Karte aus dem Spiel.',
  mapNamed: 'Die Adresse nennt die Karte „{map}“. Der Editor öffnet noch keine Karten.',
  stages: 'Arbeitsschritte: {stages}',
} as const satisfies EditorMessages['shell'];
