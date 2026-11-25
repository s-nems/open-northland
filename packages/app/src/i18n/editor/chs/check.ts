import type { EditorMessages } from '../eng/index.js';

export const check = {
  name: '检查',
  summary: '游戏能否载入地图，以及哪些地方值得修改。',
} as const satisfies EditorMessages['check'];
