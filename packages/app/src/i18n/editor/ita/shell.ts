import type { EditorMessages } from '../eng/index.js';

export const shell = {
  title: 'Editor di mappe',
  underConstruction: "L'editor è ancora in costruzione. Per ora qui non si modifica nessuna mappa.",
  firstScreen: 'Qui comparirà la prima schermata: una mappa vuota o la copia di una mappa del gioco.',
  mapUnavailable: 'Impossibile aprire la mappa «{map}».',
  mapUnavailableReason: 'La mappa manca o è danneggiata.',
  stages: 'Fasi di lavoro: {stages}',
  position: 'Posizione: {x}, {y} (esagoni)',
  positionOffMap: 'Posizione: fuori dalla mappa',
  positionNone: 'Posizione: -',
  positionTip: 'Posizione del cursore in esagoni, come li contano le regole. Una casella vale due esagoni.',
  loadingTip:
    'Sposti la mappa con il tasto centrale del mouse, oppure con Spazio e il tasto sinistro. La rotellina ingrandisce dove si trova il cursore.',
} as const satisfies EditorMessages['shell'];
