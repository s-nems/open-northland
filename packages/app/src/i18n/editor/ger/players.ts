import type { EditorMessages } from '../eng/index.js';

export const players = {
  name: 'Spieler',
  summary: 'Wer spielt, womit und wo er beginnt.',
} as const satisfies EditorMessages['players'];
