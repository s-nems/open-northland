import type { EditorMessages } from '../eng/index.js';

export const players = {
  name: 'Игроки',
  summary: 'Кто играет, чем и где начинает.',
} as const satisfies EditorMessages['players'];
