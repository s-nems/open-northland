import type { EditorMessages } from '../eng/index.js';

export const terrain = {
  name: 'Terreno',
  summary: 'Suolo, acqua, rilievo, strade e meteo.',
} as const satisfies EditorMessages['terrain'];
