import type { EditorMessages } from '../eng/index.js';

export const objects = {
  name: 'Objekte',
  summary: 'Bäume, Felsen, Vorkommen, Tiere, Fische, Gebäude und Menschen.',
} as const satisfies EditorMessages['objects'];
