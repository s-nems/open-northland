import type { EditorMessages } from '../eng/index.js';

export const rules = {
  name: '规则',
  summary: '对局中发生什么，以及对局如何结束。',
} as const satisfies EditorMessages['rules'];
