import type { EditorMessages } from '../eng/index.js';

export const shell = {
  title: 'Edytor map',
  underConstruction: 'Edytor jest w budowie. Na razie nie da się tu jeszcze zmieniać map.',
  firstScreen: 'Tu pojawi się pierwszy ekran: „Pusta mapa” albo „Kopia mapy z gry”.',
  mapUnavailable: 'Nie udało się otworzyć mapy „{map}”.',
  mapUnavailableReason: 'Mapy nie ma albo jest uszkodzona.',
  stages: 'Etapy pracy: {stages}',
  position: 'Pozycja: {x}, {y} (hexy)',
  positionOffMap: 'Pozycja: poza mapą',
  positionNone: 'Pozycja: -',
  positionTip: 'Pozycja kursora w hexach, tak jak w regułach. Jedno pole to dwa hexy.',
  loadingTip:
    'Mapę przesuwasz środkowym przyciskiem myszy albo Spacją i lewym przyciskiem. Kółko przybliża w miejscu kursora.',
} as const satisfies EditorMessages['shell'];
