import type { EditorMessages } from '../eng/index.js';

export const texts = {
  name: 'Teksty i pliki',
  summary: 'To, co gracz czyta, widzi i słyszy.',
} as const satisfies EditorMessages['texts'];
