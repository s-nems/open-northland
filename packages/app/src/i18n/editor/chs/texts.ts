import type { EditorMessages } from '../eng/index.js';

export const texts = {
  name: '文本和文件',
  summary: '玩家读到、看到和听到的内容。',
} as const satisfies EditorMessages['texts'];
