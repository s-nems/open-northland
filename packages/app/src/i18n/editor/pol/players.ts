import type { EditorMessages } from '../eng/index.js';

export const players = {
  name: 'Gracze',
  summary: 'Kto gra, czym i gdzie zaczyna.',
} as const satisfies EditorMessages['players'];
