import type { EditorMessages } from '../eng/index.js';

export const shell = {
  title: 'Редактор карт',
  underConstruction: 'Редактор ещё в разработке. Пока здесь нельзя изменить карту.',
  firstScreen: 'Здесь появится первый экран: пустая карта или копия карты из игры.',
  mapNamed: 'Адрес указывает на карту «{map}». Редактор пока не открывает карты.',
  stages: 'Этапы работы: {stages}',
} as const satisfies EditorMessages['shell'];
