import type { EditorMessages } from '../eng/index.js';

export const players = {
  name: 'Giocatori',
  summary: 'Chi gioca, con che cosa e dove comincia.',
} as const satisfies EditorMessages['players'];
