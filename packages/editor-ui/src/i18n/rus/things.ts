import type { EditorMessages } from '../eng/index.js';

export const things = {
  search: 'Поиск',
  searchLabel: 'Найти в списке',
  searchTip:
    'Ищет в названиях и в том, что строка говорит под названием: где это, сколько их на карте, его номер.',
  add: 'Добавить',
  addTip: 'Выберите, что добавить',
  noMatch: 'Ничего не подходит под поиск.',
  noRules: 'без правил',
  nameEmpty: 'Название не может быть пустым.',
  delete: 'Удалить',
  showUsers: 'Показать в списке ({count})',
  explain: 'Пояснение: {name}',
  explainThing: 'Что это?',
  perSeat: 'Отдельно у каждого игрока',
  perSeatTip:
    'У каждого игрока свой экземпляр. Правило, повторяемое для игроков, читает и меняет экземпляр своего игрока',
  perSeatOption: 'Счётчик, начальное значение которого игрок выбирает перед игрой, один для всех',
  roles: { conditions: 'В условиях', actions: 'В действиях' },
  deleting: {
    keep: 'В этих строках останется пустое поле: карта не запустится, пока вы его не заполните.',
    cancel: 'Отмена',
  },
} as const satisfies EditorMessages['rules']['things'];
