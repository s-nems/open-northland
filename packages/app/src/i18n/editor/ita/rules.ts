import type { EditorMessages } from '../eng/index.js';

export const rules = {
  name: 'Regole',
  summary: 'Che cosa accade durante la partita e come finisce.',
} as const satisfies EditorMessages['rules'];
