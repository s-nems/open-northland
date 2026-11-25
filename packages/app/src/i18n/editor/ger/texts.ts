import type { EditorMessages } from '../eng/index.js';

export const texts = {
  name: 'Texte und Dateien',
  summary: 'Was der Spieler liest, sieht und hört.',
} as const satisfies EditorMessages['texts'];
