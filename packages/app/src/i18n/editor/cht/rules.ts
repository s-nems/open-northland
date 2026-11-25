import type { EditorMessages } from '../eng/index.js';

export const rules = {
  name: '規則',
  summary: '對局中發生什麼，以及對局如何結束。',
} as const satisfies EditorMessages['rules'];
