import type { EditorMessages } from '../eng/index.js';

export const rules = {
  name: 'Regeln',
  summary: 'Was während der Partie geschieht und wie sie endet.',
} as const satisfies EditorMessages['rules'];
