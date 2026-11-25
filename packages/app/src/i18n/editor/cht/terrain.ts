import type { EditorMessages } from '../eng/index.js';

export const terrain = {
  name: '地形',
  summary: '地面、水域、地勢、道路和天氣。',
} as const satisfies EditorMessages['terrain'];
