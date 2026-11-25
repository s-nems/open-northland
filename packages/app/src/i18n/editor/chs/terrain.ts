import type { EditorMessages } from '../eng/index.js';

export const terrain = {
  name: '地形',
  summary: '地面、水域、地势、道路和天气。',
} as const satisfies EditorMessages['terrain'];
