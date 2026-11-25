import type { EditorMessages } from '../eng/index.js';

export const players = {
  name: '玩家',
  summary: '谁来玩，用什么，从哪里开始。',
} as const satisfies EditorMessages['players'];
