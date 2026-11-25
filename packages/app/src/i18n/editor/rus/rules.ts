import type { EditorMessages } from '../eng/index.js';

export const rules = {
  name: 'Правила',
  summary: 'Что происходит во время партии и чем она заканчивается.',
} as const satisfies EditorMessages['rules'];
