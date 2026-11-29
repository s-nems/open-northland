export const first = {
  subtitle: { none: 'У вас ещё нет ни одной карты. С чего начнёте?', some: 'С чего начнёте?' },
  blank: {
    title: 'Пустая карта',
    text: 'Вы выбираете тип, размер и почву, а остальное рисуете по-своему.',
    players:
      'Прежде чем на ней можно будет играть, новой карте нужны игроки и их старты: их добавляют на этапе «Игроки».',
    start: 'Начать с пустой карты',
  },
  copy: {
    title: 'Копия карты из игры',
    text: 'Вы открываете готовую карту и меняете что хотите. Оригинал в игре остаётся нетронутым.',
    all: 'Все карты из игры',
  },
  library: 'Мои карты ({count})',
  libraryTip: 'Ваши сохранённые карты, с поиском и корзиной',
  newMap: {
    title: 'Новая карта',
    subtitle: 'Всё это можно изменить позже.',
    kind: 'Тип карты',
    kinds: {
      skirmish: {
        name: 'Схватка',
        note: 'Кто каким игроком играет, решается перед началом игры. Побеждает тот, кто одолеет всех соперников. Правила не нужны.',
      },
      scenario: {
        name: 'Сценарий',
        note: 'Карта с сюжетом: заранее известно, каким игроком играет человек. Брифинги, цели и правила ведут игру.',
      },
    },
    size: 'Размер',
    sizes: { small: 'Маленькая', medium: 'Средняя', large: 'Большая', custom: 'Свой размер' },
    cells: '{width} x {height} клеток',
    customNote: 'от {least} до {most} клеток по стороне',
    width: 'Ширина в клетках',
    height: 'Высота в клетках',
    ground: 'Начальная почва',
    groundTip: '{ground}: этой почвой сначала покрыта вся карта',
    name: 'Название карты',
    cancel: 'Отмена',
    create: 'Создать карту',
    terrain: 'Starting terrain',
    terrains: {
      plain: { name: 'One ground', note: 'You pick the size and the ground below.' },
      picture: {
        name: 'Own picture',
        note: 'A plan from a paint program: a pixel is one cell.',
      },
    },
    picture: {
      choose: 'Choose a picture…',
      chooseTip: 'A PCX or PNG picture from disk; you can also drop it on the preview',
      drop: 'Drop a PCX or PNG picture here',
      none: 'No picture chosen',
      hint: 'Paint with the colours of the legend. The picture has as many pixels as the map has cells: {least} to {most} a side.',
      reading: 'Reading the picture…',
      picture: 'Picture',
      map: 'Map',
      size: 'Map of {width} x {height} cells',
      template: 'Download template',
      templateTip:
        'A PCX picture of {side} x {side} pixels: all meadow, with a palette of the legend colours, to paint in a paint program',
      templateFile: 'map-template.pcx',
      legend: 'Legend: colour and ground',
      colourTip: '{ground}: colour {hex}, number {index} in the template palette',
      strange:
        '{share} of the picture has colours outside the legend. Those cells get the ground "{ground}"; they are pink in the map preview.',
      strangeTip: 'A colour outside the legend: {hex}',
      refusals: {
        fileSize: 'This file has {size} MB, and a map picture may have at most {most} MB.',
        format: 'This is not a PCX or PNG picture.',
        pcxColours:
          'This PCX does not have 256 colours with a palette. Save it as an 8-bit picture (256 colours) or as PNG.',
        pcxLayout: 'This PCX cannot be read. Save it again or as PNG.',
        broken: 'This picture cannot be read: the file is damaged or incomplete.',
        side: 'The picture has {width} x {height} pixels, and a map has {least} to {most} cells a side: one pixel is one cell.',
        noLegendColour:
          'No pixel of this picture has a legend colour. Paint with the legend colours or the template palette.',
      },
    },
  },
  gameMaps: {
    title: 'Открыть копию карты из игры',
    subtitle: 'Копия попадает в «Мои карты» под новым названием. Карта из игры не меняется.',
    search: {
      placeholder: 'Найти карту…',
      label: 'Найти карту из игры',
      tip: 'Ищет в названиях карт, на любом их языке',
    },
    open: 'Открыть копию',
    openTip: 'Открывает копию карты «{name}»',
    campaign: 'миссия кампании',
    players: { one: '{count} игрок', few: '{count} игрока', many: '{count} игроков' },
    none: 'Ничего не подходит под этот поиск.',
    unavailable: 'Не удалось прочитать список карт из игры.',
    close: 'Закрыть',
  },
  refused: {
    firstScreen: 'Первый экран редактора',
    title: 'Такую новую карту редактор создать не может.',
    kind: 'Адрес не называет тип карты, который знает редактор.',
    ground: 'Адрес называет почву, с которой новая карта начинаться не может.',
    picture:
      'The picture this map was to be made from is no longer loaded, for example after the page was reloaded. Go back to the first screen and choose it again.',
  },
} as const;
