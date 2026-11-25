import type { EditorMessages } from '../eng/index.js';

export const shell = {
  title: 'Edytor map',
  underConstruction: 'Edytor jest w budowie. Na razie nie da się tu jeszcze zmieniać map.',
  firstScreen: 'Tu pojawi się pierwszy ekran: „Pusta mapa” albo „Kopia mapy z gry”.',
  mapNamed: 'Adres wskazuje mapę „{map}”. Edytor jeszcze nie otwiera map.',
  stages: 'Etapy pracy: {stages}',
} as const satisfies EditorMessages['shell'];
