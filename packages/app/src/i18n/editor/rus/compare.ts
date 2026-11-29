import type { EditorMessages } from '../eng/index.js';

const forms = (one: string, few: string, many: string) => ({ one, few, many });

/** Слова «Porównanie startów» на этапе Gracze. */
export const compareWords = {
  open: 'Сравнение стартов',
  title: 'Сравнение стартов',
  subtitle: 'С чем начинает каждый игрок и что лежит вокруг его старта, в пределах {radius} гексов.',
  back: 'Назад к списку игроков',
  radius: 'Neighbourhood radius in hexes',
  rest: 'Seats no person can take',
  empty: 'Пока нет игроков для сравнения.',
  player: 'Игрок',
  columns: {
    people: 'Люди',
    buildings: 'Здания',
    goods: 'Запасы',
    room: 'Место под застройку',
    trees: 'Деревья',
    stone: 'Камень',
    deposits: 'Залежи',
    fish: 'Рыба',
    rival: 'До ближайшего соперника',
  },
  tips: {
    people: 'Все люди игрока на карте.',
    buildings: 'Все здания игрока на карте вместе со штабом.',
    goods:
      'Товары в зданиях, повозках и кораблях старта; у игрока без штаба во всех его зданиях, повозках и кораблях.',
    room: 'Земля вокруг старта, на которой сейчас можно поставить здание. Деревья, скалы и здания её занимают.',
    trees:
      'Деревья вокруг старта, которые лесоруб рубит на древесину. Кусты, грибы, травы и пшеница не считаются.',
    stone: 'Сколько камня дают скалы вокруг старта.',
    deposits:
      'Сколько железа, золота и глины в залежах вокруг старта. Каждый товар сравнивается отдельно: значок показывает, чего у игрока меньше всех или нет совсем.',
    fish: 'Сколько рыбы в косяках вокруг старта.',
    rival:
      'Шаги пешком до ближайшего соперника, в обход воды и всего, что стоит на пути. Соперник: враг (до его штаба, а без штаба до его ближайшего здания или человека) или нейтральный игрок со штабом (до штаба); союзник никогда.',
  },
  room: forms('{count} клетка', '{count} клетки', '{count} клеток'),
  hexes: forms('{count} гекс', '{count} гекса', '{count} гексов'),
  rival: 'соперник: {player}',
  noRival: 'нет соперника',
  noRoute: 'пешком не дойти',
  straight: 'по прямой {hexes}, соперник: {player}',
  goodsJoiner: ' · ',
  good: '{good} {units}',
  goodMissing: '{good}: нет',
  goodLowest: '{good}: меньше всех',
  lowest: 'меньше всех',
  nearest: 'ближе всех',
  closed: 'Закрыт: его нет в игре.',
  noStart: 'Без места старта.',
  place: 'Поставить старт',
  pick: 'Показать этот старт на карте',
  position: '{hx}, {hy}',
  unitsPosition: 'старт без штаба, {hx}, {hy}',
  note: 'The warning sign marks the lowest value of a column only where it is below {share} of the column’s middle value (half the players have more, half less). Only the seats a person can take are compared; the rest get figures without signs, and where no person can take any seat, every seat is compared. A rival is an enemy, or a neutral player with headquarters, one with no stored relation included; never an ally. It is advice, not an error: an uneven map may be meant.',
} as const satisfies EditorMessages['players']['compare'];
