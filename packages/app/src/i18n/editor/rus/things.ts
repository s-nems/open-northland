import type { EditorMessages } from '../eng/index.js';

export const things = {
  add: 'Добавить',
  noRules: 'без правил',
  nameEmpty: 'Название не может быть пустым.',
  delete: 'Удалить',
  showUsers: 'Показать эти правила в списке ({count})',
  deleting: {
    keep: 'В этих строках останется пустое поле: карта не запустится, пока ты его не заполнишь.',
    cancel: 'Отмена',
  },
} as const satisfies EditorMessages['rules']['things'];
