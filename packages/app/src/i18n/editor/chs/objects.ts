import type { EditorMessages } from '../eng/index.js';

export const objects = {
  name: '物体',
  summary: '树木、岩石、矿藏、动物、鱼群、建筑和人。',
} as const satisfies EditorMessages['objects'];
