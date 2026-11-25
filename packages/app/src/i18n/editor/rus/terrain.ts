import type { EditorMessages } from '../eng/index.js';

export const terrain = {
  name: 'Местность',
  summary: 'Почва, вода, рельеф, дороги и погода.',
} as const satisfies EditorMessages['terrain'];
