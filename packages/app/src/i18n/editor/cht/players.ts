import type { EditorMessages } from '../eng/index.js';

export const players = {
  name: '玩家',
  summary: '誰來玩，用什麼，從哪裡開始。',
} as const satisfies EditorMessages['players'];
