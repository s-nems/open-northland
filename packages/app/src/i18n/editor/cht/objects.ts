import type { EditorMessages } from '../eng/index.js';

export const objects = {
  name: '物體',
  summary: '樹木、岩石、礦藏、動物、魚群、建築和人。',
} as const satisfies EditorMessages['objects'];
