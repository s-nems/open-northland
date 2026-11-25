import type { EditorMessages } from '../eng/index.js';

export const terrain = {
  name: 'Gelände',
  summary: 'Untergrund, Wasser, Relief, Wege und Wetter.',
} as const satisfies EditorMessages['terrain'];
