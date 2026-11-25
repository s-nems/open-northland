import type { EditorMessages } from '../eng/index.js';

export const objects = {
  name: 'Объекты',
  summary: 'Деревья, скалы, залежи, животные, рыба, здания и люди.',
} as const satisfies EditorMessages['objects'];
