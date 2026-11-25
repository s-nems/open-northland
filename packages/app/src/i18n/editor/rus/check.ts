import type { EditorMessages } from '../eng/index.js';

export const check = {
  name: 'Проверка',
  summary: 'Загрузит ли игра карту и что стоит исправить.',
} as const satisfies EditorMessages['check'];
