import type { EditorMessages } from '../eng/index.js';

export const check = {
  name: 'Prüfung',
  summary: 'Ob das Spiel die Karte lädt und was sich zu verbessern lohnt.',
} as const satisfies EditorMessages['check'];
