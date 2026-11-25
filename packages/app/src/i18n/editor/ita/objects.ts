import type { EditorMessages } from '../eng/index.js';

export const objects = {
  name: 'Oggetti',
  summary: 'Alberi, rocce, giacimenti, animali, pesci, edifici e persone.',
} as const satisfies EditorMessages['objects'];
