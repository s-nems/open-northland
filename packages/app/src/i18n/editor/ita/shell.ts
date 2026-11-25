import type { EditorMessages } from '../eng/index.js';

export const shell = {
  title: 'Editor di mappe',
  underConstruction: "L'editor è ancora in costruzione. Per ora qui non si modifica nessuna mappa.",
  firstScreen: 'Qui comparirà la prima schermata: una mappa vuota o la copia di una mappa del gioco.',
  mapNamed: "L'indirizzo indica la mappa «{map}». L'editor non apre ancora le mappe.",
  stages: 'Fasi di lavoro: {stages}',
} as const satisfies EditorMessages['shell'];
