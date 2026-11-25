import type { EditorMessages } from '../eng/index.js';

export const texts = {
  name: '文字與檔案',
  summary: '玩家讀到、看到和聽到的內容。',
} as const satisfies EditorMessages['texts'];
