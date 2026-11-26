import type { EditorMessages } from '../eng/index.js';

export const things = {
  add: 'Добавить',
  noRules: 'без правил',
  nameEmpty: 'Название не может быть пустым.',
  delete: 'Удалить',
  showUsers: 'Показать эти правила в списке ({count})',
  roles: { conditions: 'В условиях', actions: 'В действиях' },
  computerSeat: 'игрок {seat}',
  computerLater: 'План компьютера меняется на этапе «Игроки», который ещё в разработке.',
  deleting: {
    keep: 'В этих строках останется пустое поле: карта не запустится, пока ты его не заполнишь.',
    cancel: 'Отмена',
  },
} as const satisfies EditorMessages['rules']['things'];
