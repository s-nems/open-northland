import type { EditorMessages } from '../eng/index.js';

export const check = {
  name: 'Verifica',
  summary: 'Se il gioco carica la mappa e che cosa conviene correggere.',
} as const satisfies EditorMessages['check'];
