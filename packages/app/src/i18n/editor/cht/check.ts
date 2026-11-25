import type { EditorMessages } from '../eng/index.js';

export const check = {
  name: '檢查',
  summary: '遊戲能否載入地圖，以及哪些地方值得修改。',
} as const satisfies EditorMessages['check'];
