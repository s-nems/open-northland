import type { EditorMessages } from '../eng/index.js';

export const objects = {
  name: 'Obiekty',
  summary: 'Drzewa, skały, złoża, zwierzęta, ryby, budynki i ludzie.',
} as const satisfies EditorMessages['objects'];
