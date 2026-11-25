import type { EditorMessages } from '../eng/index.js';

export const players = {
  name: 'Spieler',
} as const satisfies EditorMessages['players'];
