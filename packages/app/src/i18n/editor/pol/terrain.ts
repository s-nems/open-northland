import type { EditorMessages } from '../eng/index.js';

export const terrain = {
  name: 'Teren',
  summary: 'Podłoże, woda, rzeźba, drogi i pogoda.',
} as const satisfies EditorMessages['terrain'];
