import type { EditorMessages } from '../eng/index.js';

export const check = {
  name: 'Sprawdzenie',
  summary: 'Czy gra wczyta mapę i co warto poprawić.',
} as const satisfies EditorMessages['check'];
