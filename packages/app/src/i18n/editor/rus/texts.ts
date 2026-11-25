import type { EditorMessages } from '../eng/index.js';

export const texts = {
  name: 'Тексты и файлы',
  summary: 'То, что игрок читает, видит и слышит.',
} as const satisfies EditorMessages['texts'];
