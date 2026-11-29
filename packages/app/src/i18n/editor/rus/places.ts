import type { EditorMessages } from '../eng/index.js';

const forms = (one: string, few: string, many: string) => ({ one, few, many });

export const places = {
  intro: {
    title: 'Места',
    text: 'Точки, области и квадраты: именованные места карты, на которые указывают правила. Выберите одно из списка или добавьте новое: вы укажете его на карте и назовёте.',
  },
  sections: {
    point: { title: 'Точки', none: 'На карте ещё нет точек.' },
    area: { title: 'Области', none: 'На карте ещё нет областей.' },
    square: { title: 'Квадраты', none: 'На карте ещё нет квадратов.' },
  },
  addTips: {
    point: 'Щёлкните на карте место точки, затем назовите её.',
    area: 'Щёлкните на карте центр области и потяните, чтобы задать радиус, затем назовите её.',
    square: 'Щёлкните на карте центр квадрата и потяните, чтобы задать половину стороны, затем назовите его.',
  },
  addMenu: {
    point: {
      name: 'Point',
      hint: 'One node: a rule places, sends or turns the view there.',
    },
    area: {
      name: 'Area',
      hint: 'A circle round a centre: a rule checks who stands in it, or uncovers it.',
    },
    square: {
      name: 'Square',
      hint: 'A square round a centre: a rule changes the weather in it.',
    },
  },
  unnamed: { point: 'Точка без названия', area: 'Область без названия', square: 'Квадрат без названия' },
  usedIn: { one: 'в правиле {rule}', more: 'в правиле {rule} и других' },
  names: { point: 'Название точки', area: 'Название области', square: 'Название квадрата' },
  offMap: '{where}, за пределами карты',
  about: 'Название видит только автор: так это место называют предложения правил.',
  leads: {
    point:
      'Точка обозначает одну позицию на карте. Правило ставит в ней людей, здания или сундуки, отправляет туда людей или переносит туда вид игрока.',
    area: 'Область задают центр и радиус: в неё входит каждый гекс не дальше от центра, чем радиус, включая край. Правило проверяет, кто в ней стоит, или открывает её.',
    square:
      'Квадрат задают центр и половина стороны: столько гексов от центра в каждую сторону. Правило меняет в нём погоду.',
  },
  offMapWarning:
    'Это место лежит за пределами карты, поэтому правила ничего в нём не найдут. Введите положение или укажите его на карте заново.',
  sizes: { area: 'Радиус', square: 'Половина стороны' },
  sizeTip:
    'From 0. A rule reaches the hexes no farther than the size; a computer plan’s condition and a tint reach a little less.',
  wholeMap: 'Whole map',
  wholeMapValue: 'whole map',
  wholeMapTip:
    'The place reaches every hex of the map wherever its centre lies. Switched off, it gets back the size it had.',
  centreOnly:
    'A range of 0 holds the centre hex alone in a rule, and nothing in a computer plan’s condition. Careful: "reveal area" reveals the whole map for such an area.',
  repick: 'Указать на карте заново',
  repickBanners: {
    point: 'Укажите на карте новое место точки {name}',
    area: 'Укажите на карте новый центр области {name}',
    square: 'Укажите на карте новый центр квадрата {name}',
  },
  repickTips: {
    point: 'Щёлкните новое место. Правила, которые используют эту точку, последуют за ней.',
    area: 'Щёлкните новый центр или потяните от него, чтобы задать и радиус. Правила, которые используют эту область, последуют за ней.',
    square:
      'Щёлкните новый центр или потяните от него, чтобы задать и половину стороны. Правила, которые используют этот квадрат, последуют за ним.',
  },
  usedBy: 'Используется в правилах',
  unused: {
    point: 'Ни одно правило не использует эту точку.',
    area: 'Ни одно правило не использует эту область.',
    square: 'Ни одно правило не использует этот квадрат.',
  },
  computer: 'Его использует и план компьютера: {seats}.',
  deleting: {
    titles: {
      point: 'Удалить точку {name}?',
      area: 'Удалить область {name}?',
      square: 'Удалить квадрат {name}?',
    },
    confirms: { point: 'Удалить точку', area: 'Удалить область', square: 'Удалить квадрат' },
    deleted: {
      point: 'Точка {name} удалена.',
      area: 'Область {name} удалена.',
      square: 'Квадрат {name} удалён.',
    },
    lines: forms(
      'Его использует {count} строка правил.',
      'Его используют {count} строки правил.',
      'Его используют {count} строк правил.',
    ),
    computer: 'План компьютера ({seats}) потеряет это место: его поле останется пустым.',
  },
} as const satisfies EditorMessages['rules']['places'];
