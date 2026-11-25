import type { EditorMessages } from '../eng/index.js';

export const rules = {
  name: 'Reguły',
  summary: 'Co się dzieje w trakcie gry i jak się ona kończy.',
} as const satisfies EditorMessages['rules'];
