import type { EditorMessages } from '../eng/index.js';

export const texts = {
  name: 'Testi e file',
  summary: 'Ciò che il giocatore legge, vede e ascolta.',
} as const satisfies EditorMessages['texts'];
