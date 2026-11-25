import type { EditorMessages } from '../eng/index.js';

export const shell = {
  title: 'Редактор карт',
  underConstruction: 'Редактор ещё в разработке. Пока здесь нельзя изменить карту.',
  firstScreen: 'Здесь появится первый экран: пустая карта или копия карты из игры.',
  mapUnavailable: 'Не удалось открыть карту «{map}».',
  mapUnavailableReason: 'Карты нет или она повреждена.',
  stages: 'Этапы работы: {stages}',
  position: 'Позиция: {x}, {y} (гексы)',
  positionOffMap: 'Позиция: за пределами карты',
  positionNone: 'Позиция: -',
  positionTip: 'Позиция курсора в гексах, как их считают правила. Одна клетка равна двум гексам.',
  loadingTip:
    'Карта двигается средней кнопкой мыши или пробелом с левой кнопкой. Колесо приближает там, где стоит курсор.',
} as const satisfies EditorMessages['shell'];
